import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export type IntegrateOptions = {
  dryRun?: boolean;
  hooks?: boolean;
};

export type IntegrationPlan = {
  root: string;
  detected: string[];
  actions: string[];
  packageManager?: PackageManager;
  packageJsonPath?: string;
  hookUpdates?: Array<{ filePath: string; contents: string }>;
};

type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';
type PackageJson = {
  packageManager?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  [key: string]: unknown;
};

const PROJECT_MARKERS: Array<[string, string]> = [
  ['package.json', 'Node.js'],
  ['pyproject.toml', 'Python'],
  ['Cargo.toml', 'Rust'],
  ['go.mod', 'Go'],
  ['pom.xml', 'Java / Maven'],
  ['build.gradle', 'Java / Gradle'],
  ['build.gradle.kts', 'Kotlin / Gradle'],
  ['Gemfile', 'Ruby'],
  ['composer.json', 'PHP'],
  ['CMakeLists.txt', 'C / C++'],
];

/** Detect the repository's existing setup and add the Node.js package integration when available. */
export async function integrateProject(
  targetDirectory: string,
  options: IntegrateOptions = {},
): Promise<IntegrationPlan> {
  const root = await findProjectRoot(path.resolve(targetDirectory));
  const entries = new Set(await readdir(root));
  const detected = PROJECT_MARKERS.filter(([marker]) => entries.has(marker)).map(([, type]) => type);
  const plan: IntegrationPlan = { root, detected, actions: [] };
  let packageJson: PackageJson | undefined;
  let desiredNodeVersion: string | undefined;
  let hasAiDependency = false;

  if (entries.has('.pre-commit-config.yaml')) detected.push('pre-commit');
  if (entries.has('.husky')) detected.push('Husky');
  if (entries.has('.github')) detected.push('GitHub Actions');
  if (entries.has('Makefile')) detected.push('Make');
  if (entries.has('Justfile') || entries.has('justfile')) detected.push('Just');
  if (entries.has('Taskfile.yml') || entries.has('Taskfile.yaml')) detected.push('Task');
  if ([...entries].some((name) => name.endsWith('.sln') || name.endsWith('.csproj'))
      || entries.has('Directory.Build.props') || entries.has('Directory.Build.targets')) detected.push('.NET');
  if (entries.has('lefthook.yml') || entries.has('lefthook.yaml')) detected.push('Lefthook');

  if (entries.has('package.json')) {
    plan.packageJsonPath = path.join(root, 'package.json');
    plan.packageManager = await detectPackageManager(root);
    const packageText = await readFile(plan.packageJsonPath, 'utf8');
    packageJson = parsePackageJson(packageText, plan.packageJsonPath);
    if (isRecord(packageJson['simple-git-hooks'])) detected.push('simple-git-hooks');
    desiredNodeVersion = `^${getCliVersion()}`;
    if (packageJson.scripts !== undefined && !isRecord(packageJson.scripts)) {
      throw new Error(`${plan.packageJsonPath} has a scripts field that is not an object.`);
    }
    const existingScript = packageJson.scripts?.['ai:check'];
    if (existingScript !== undefined && existingScript !== 'ai-pantry check') {
      throw new Error(`Cannot add ai:check because ${plan.packageJsonPath} already defines it as ${JSON.stringify(existingScript)}.`);
    }
    const existingDependency = packageJson.devDependencies?.['ai-pantry']
      ?? packageJson.dependencies?.['ai-pantry']
      ?? packageJson.optionalDependencies?.['ai-pantry'];
    hasAiDependency = existingDependency !== undefined;
    if (existingDependency === undefined) {
      plan.actions.push(`${plan.packageManager} add ai-pantry@${desiredNodeVersion} as a dev dependency`);
    } else {
      plan.actions.push(`Keep the existing ai-pantry dependency (${existingDependency})`);
    }
    if (existingScript === undefined) plan.actions.push('Add package script: ai:check = ai-pantry check');
    else plan.actions.push('Keep the existing ai:check package script');
  }

  const hookManagers = [
    ...(entries.has('.pre-commit-config.yaml') ? ['pre-commit'] : []),
    ...(entries.has('.husky') ? ['Husky'] : []),
    ...(entries.has('lefthook.yml') || entries.has('lefthook.yaml') ? ['Lefthook'] : []),
    ...(detected.includes('simple-git-hooks') ? ['simple-git-hooks'] : []),
  ];
  if (options.hooks) {
    if (hookManagers.length > 1) {
      throw new Error(`Multiple hook managers detected (${hookManagers.join(', ')}); integrate only one hook manager at a time.`);
    }
    if (entries.has('.pre-commit-config.yaml')) {
      const filePath = path.join(root, '.pre-commit-config.yaml');
      const current = await readFile(filePath, 'utf8');
      const entry = plan.packageJsonPath && plan.packageManager
        ? packageScriptCommand(plan.packageManager)
        : 'ai-pantry check';
      const updated = addPreCommitHook(current, entry);
      if (updated === current) plan.actions.push('Keep the existing ai-pantry pre-commit hook');
      else {
        plan.actions.push(`Add ai-pantry check to ${filePath}`);
        plan.hookUpdates = [{ filePath, contents: updated }];
      }
    } else if (entries.has('.husky')) {
      const filePath = path.join(root, '.husky', 'pre-commit');
      const command = plan.packageJsonPath && plan.packageManager
        ? packageScriptCommand(plan.packageManager)
        : 'ai-pantry check';
      const current = await readOptionalFile(filePath);
      const line = command;
      const updated = current === undefined
        ? `#!/usr/bin/env sh\n${line}\n`
        : current.split(/\r?\n/).includes(line) ? current : `${current.replace(/\s*$/, '')}\n${line}\n`;
      if (updated === current) plan.actions.push('Keep the existing ai-pantry Husky hook');
      else {
        plan.actions.push(`Add ai-pantry check to ${filePath}`);
        plan.hookUpdates = [{ filePath, contents: updated }];
      }
    } else {
      const unsupported = detected.filter((type) => ['Lefthook', 'simple-git-hooks'].includes(type));
      plan.actions.push(unsupported.length > 0
        ? `Detected ${unsupported.join(', ')}, but automatic hook editing is not supported yet`
        : 'No supported pre-commit manager found; no Git hook will be installed');
    }
  } else if (hookManagers.length > 0) {
    plan.actions.push(`Hook manager detected (${hookManagers.join(', ')}); pass --hooks to add the check`);
  } else if (entries.has('.git')) {
    plan.actions.push('No supported pre-commit manager found; no local Git hook or core.hooksPath will be changed');
  }

  if (!options.dryRun && packageJson && plan.packageManager && desiredNodeVersion && plan.packageJsonPath) {
    if (!hasAiDependency) installDependency(root, plan.packageManager, desiredNodeVersion);
    packageJson.scripts = { ...packageJson.scripts, 'ai:check': 'ai-pantry check' };
    await writeFile(plan.packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
  }
  if (!options.dryRun && plan.hookUpdates) {
    for (const update of plan.hookUpdates) {
      await mkdir(path.dirname(update.filePath), { recursive: true });
      await writeFile(update.filePath, update.contents);
      if (path.basename(update.filePath) === 'pre-commit' && path.basename(path.dirname(update.filePath)) === '.husky') {
        await chmod(update.filePath, 0o755);
      }
    }
  }

  if (!entries.has('package.json')) {
    plan.actions.push('No root package.json found; no Node package integration is available');
  }
  if (entries.has('.github')) {
    plan.actions.push('GitHub Actions detected; existing workflow files are left unchanged');
  }

  return plan;
}

export function formatIntegrationPlan(plan: IntegrationPlan, dryRun: boolean): string[] {
  const lines = [`Repository: ${plan.root}`];
  lines.push(plan.detected.length > 0 ? `Detected: ${plan.detected.join(', ')}` : 'Detected: no supported project markers');
  for (const action of plan.actions) lines.push(`${dryRun ? 'Would' : 'Action'}: ${action}`);
  lines.push(dryRun ? 'Dry run: no files were changed.' : 'Integration complete.');
  return lines;
}

async function findProjectRoot(directory: string): Promise<string> {
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: directory, encoding: 'utf8' });
  if (result.status === 0 && result.stdout.trim()) return path.resolve(result.stdout.trim());
  return directory;
}

async function detectPackageManager(root: string): Promise<PackageManager> {
  const packagePath = path.join(root, 'package.json');
  const packageJson = parsePackageJson(await readFile(packagePath, 'utf8'), packagePath);
  const declaredManager = packageJson.packageManager?.split('@')[0];
  const validManagers: PackageManager[] = ['npm', 'pnpm', 'yarn', 'bun'];
  if (declaredManager && validManagers.includes(declaredManager as PackageManager)) {
    return declaredManager as PackageManager;
  }
  if (declaredManager) throw new Error(`Unsupported package manager "${declaredManager}" in ${packagePath}.`);

  const files = new Set(await readdir(root));
  const lockfiles: Array<[string, PackageManager]> = [
    ['package-lock.json', 'npm'],
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
  ];
  const found = lockfiles.filter(([file]) => files.has(file)).map(([, manager]) => manager);
  const managers = [...new Set(found)];
  if (managers.length > 1) {
    throw new Error(`Multiple Node.js lockfiles found in ${root}; set packageManager in package.json to choose one.`);
  }
  return managers[0] ?? 'npm';
}

function packageScriptCommand(manager: PackageManager): string {
  return manager === 'npm' ? 'npm run ai:check' : `${manager} run ai:check`;
}

function addPreCommitHook(contents: string, entry: string): string {
  if (/^\s*-\s*id:\s*ai-pantry-check\s*$/m.test(contents)) return contents;
  const hook = [
    '  - repo: local',
    '    hooks:',
    '      - id: ai-pantry-check',
    '        name: Check ai-pantry numbering',
    `        entry: ${entry}`,
    '        language: system',
    '        pass_filenames: false',
  ].join('\n');
  const lines = contents.replace(/\r\n/g, '\n').split('\n');
  const reposIndex = lines.findIndex((line) => /^repos\s*:/.test(line));
  if (reposIndex < 0) {
    const prefix = contents.trim() ? `${contents.replace(/\s*$/, '')}\n` : '';
    return `${prefix}repos:\n${hook}\n`;
  }
  const reposValue = lines[reposIndex].slice(lines[reposIndex].indexOf(':') + 1).replace(/#.*$/, '').trim();
  if (reposValue !== '' && reposValue !== '[]') {
    throw new Error('Cannot safely add the pre-commit hook because repos must be a YAML list.');
  }
  if (reposValue === '[]') {
    lines[reposIndex] = 'repos:';
    lines.splice(reposIndex + 1, 0, hook);
    return `${lines.join('\n').replace(/\n*$/, '\n')}`;
  }
  const nextTopLevel = lines.findIndex((line, index) => index > reposIndex && /^\S/.test(line) && !/^\s*#/.test(line));
  const insertAt = nextTopLevel < 0 ? lines.length : nextTopLevel;
  if (insertAt === reposIndex + 1) {
    throw new Error('Cannot safely add the pre-commit hook because repos is not a YAML list.');
  }
  lines.splice(insertAt, 0, hook);
  return `${lines.join('\n').replace(/\n*$/, '\n')}`;
}

async function readOptionalFile(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function installDependency(root: string, manager: PackageManager, version: string): void {
  const commands: Record<PackageManager, [string, string[]]> = {
    npm: ['npm', ['install', '--save-dev', `ai-pantry@${version}`]],
    pnpm: ['pnpm', ['add', '--save-dev', `ai-pantry@${version}`]],
    yarn: ['yarn', ['add', '--dev', `ai-pantry@${version}`]],
    bun: ['bun', ['add', '--dev', `ai-pantry@${version}`]],
  };
  const [command, args] = commands[manager];
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  if (result.error || result.status !== 0) {
    const detail = (result.error?.message ?? result.stderr.trim()) || `exit code ${result.status}`;
    throw new Error(`Could not install ai-pantry with ${manager}: ${detail}`);
  }
}

function parsePackageJson(text: string, filePath: string): PackageJson {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('expected a JSON object');
    return value as PackageJson;
  } catch (error) {
    throw new Error(`Could not read ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function isRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getCliVersion(): string {
  const packagePath = new URL('../package.json', import.meta.url);
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8')) as { version: string };
  return packageJson.version;
}
