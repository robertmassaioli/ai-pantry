import { readFile, readdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export type IntegrateOptions = {
  dryRun?: boolean;
};

export type IntegrationPlan = {
  root: string;
  detected: string[];
  actions: string[];
  packageManager?: PackageManager;
  packageJsonPath?: string;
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

  if (entries.has('.pre-commit-config.yaml')) detected.push('pre-commit');
  if (entries.has('.husky')) detected.push('Husky');
  if (entries.has('.github')) detected.push('GitHub Actions');
  if (entries.has('Makefile')) detected.push('Make');
  if (entries.has('Justfile') || entries.has('justfile')) detected.push('Just');
  if (entries.has('Taskfile.yml') || entries.has('Taskfile.yaml')) detected.push('Task');

  if (entries.has('package.json')) {
    plan.packageJsonPath = path.join(root, 'package.json');
    plan.packageManager = await detectPackageManager(root);
    const packageText = await readFile(plan.packageJsonPath, 'utf8');
    const packageJson = parsePackageJson(packageText, plan.packageJsonPath);
    const desiredVersion = `^${getCliVersion()}`;
    const existingScript = packageJson.scripts?.['ai:check'];
    if (existingScript && existingScript !== 'ai-pantry check') {
      throw new Error(`Cannot add ai:check because ${plan.packageJsonPath} already defines it as ${JSON.stringify(existingScript)}.`);
    }
    const existingDependency = packageJson.devDependencies?.['ai-pantry']
      ?? packageJson.dependencies?.['ai-pantry']
      ?? packageJson.optionalDependencies?.['ai-pantry'];
    if (existingDependency === undefined) {
      plan.actions.push(`${plan.packageManager} add ai-pantry@${desiredVersion} as a dev dependency`);
    } else {
      plan.actions.push(`Keep the existing ai-pantry dependency (${existingDependency})`);
    }
    if (existingScript === undefined) plan.actions.push('Add package script: ai:check = ai-pantry check');
    else plan.actions.push('Keep the existing ai:check package script');

    if (!options.dryRun) {
      if (existingDependency === undefined) {
        installDependency(root, plan.packageManager, desiredVersion);
      }
      packageJson.scripts = { ...packageJson.scripts, 'ai:check': 'ai-pantry check' };
      await writeFile(plan.packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
    }
  }

  if (!entries.has('package.json')) {
    plan.actions.push('No root package.json found; no language-specific files will be changed automatically yet');
  }
  if (entries.has('.pre-commit-config.yaml') || entries.has('.husky')) {
    plan.actions.push('A pre-commit hook manager is present; hook wiring is not changed automatically in this version');
  } else if (entries.has('.git')) {
    plan.actions.push('No supported pre-commit manager found; no local Git hook or core.hooksPath will be changed');
  }
  if (entries.has('.github')) {
    plan.actions.push('GitHub Actions detected; existing workflow files are left unchanged');
  }

  return plan;
}

export function formatIntegrationPlan(plan: IntegrationPlan, dryRun: boolean): string[] {
  const lines = [`Repository: ${plan.root}`];
  lines.push(plan.detected.length > 0 ? `Detected: ${plan.detected.join(', ')}` : 'Detected: no supported project markers');
  for (const action of plan.actions) lines.push(`${dryRun ? 'Would' : 'Plan'}: ${action}`);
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
    const detail = result.error?.message ?? result.stderr.trim() ?? `exit code ${result.status}`;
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

function getCliVersion(): string {
  const packagePath = new URL('../package.json', import.meta.url);
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8')) as { version: string };
  return packageJson.version;
}
