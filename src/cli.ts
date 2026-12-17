#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { checkStructure } from './check.js';
import { initStructure } from './init.js';
import { getNextNumber, type DocumentKind } from './next.js';
import { fixNumberWidths } from './numbering.js';
import { formatIntegrationPlan, integrateProject } from './integrate.js';

type ParsedArgs = {
  positionals: string[];
  directory?: string;
  dryRun: boolean;
  fix: boolean;
  hooks: boolean;
};

type ParseOptions = {
  maxPositionals: number;
  allowDryRun?: boolean;
  allowFix?: boolean;
  allowHooks?: boolean;
};

const packageMetadata = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

await main();

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h') || command === '--help' || command === '-h' || command === undefined) {
    printHelp();
    return;
  }
  if (command === '--version' || command === '-v') {
    console.log(packageMetadata.version);
    return;
  }

  try {
    switch (command) {
      case 'init':
        await runInit(args);
        break;
      case 'check':
        await runCheck(args);
        break;
      case 'next':
        await runNext(args);
        break;
      case 'integrate':
        await runIntegrate(args);
        break;
      default:
        throw new Error(`Unknown command: ${command}. Run ai-pantry --help for usage.`);
    }
  } catch (error) {
    console.error(`ai-pantry: ${errorMessage(error)}`);
    process.exitCode = 1;
  }
}

async function runInit(args: string[]): Promise<void> {
  const parsed = parseArgs(args, { maxPositionals: 1, allowDryRun: true });
  const directory = resolveDirectory(parsed);
  const result = await initStructure(directory, { dryRun: parsed.dryRun });

  for (const file of result.created) {
    console.log(`${parsed.dryRun ? 'Would create' : 'Created'} ${path.relative(process.cwd(), file) || '.'}`);
  }
  for (const file of result.skipped) {
    console.log(`Kept existing ${path.relative(process.cwd(), file)}`);
  }
  if (parsed.dryRun) console.log('Dry run: no files were written.');
}

async function runCheck(args: string[]): Promise<void> {
  const parsed = parseArgs(args, { maxPositionals: 1, allowFix: true, allowDryRun: true });
  if (parsed.dryRun && !parsed.fix) {
    throw new Error('--dry-run for check requires --fix (use check --fix --dry-run to preview changes).');
  }
  const root = resolveDirectory(parsed);
  if (parsed.fix) {
    const fixes = await fixNumberWidths(root, { dryRun: parsed.dryRun });
    for (const rename of fixes.renamed) {
      console.log(`${parsed.dryRun ? 'Would rename' : 'Renamed'} ${path.relative(process.cwd(), rename.from)} -> ${path.relative(process.cwd(), rename.to)}`);
    }
    for (const filePath of fixes.updatedReferences) {
      console.log(`${parsed.dryRun ? 'Would update' : 'Updated'} filename references in ${path.relative(process.cwd(), filePath)}`);
    }
    if (fixes.renamed.length === 0) console.log('No filename width changes needed.');
    if (parsed.dryRun) {
      console.log('Dry run: no files were written.');
      return;
    }
  }

  const result = await checkStructure(root);

  if (result.issues.length > 0) {
    const details = result.issues.map((issue) => {
      const location = issue.filePath ? path.relative(process.cwd(), issue.filePath) : root;
      return `${location}: ${issue.message}`;
    });
    details.push(`Numbering check failed with ${result.issues.length} issue(s).`);
    throw new Error(details.join('\n'));
  }

  console.log(`Numbering check passed: ${result.checkedFiles} document(s) checked in ${path.relative(process.cwd(), root) || '.'}.`);
}

async function runNext(args: string[]): Promise<void> {
  const [kindArg, ...options] = args;
  if (!isDocumentKind(kindArg)) {
    throw new Error('Choose one document kind: proposal, note, or spec.');
  }

  const parsed = parseArgs(options, { maxPositionals: 1 });
  const next = await getNextNumber(resolveDirectory(parsed), kindArg);
  console.log(`Next ${kindArg} number: ${String(next.number).padStart(next.width, '0')}`);
}

async function runIntegrate(args: string[]): Promise<void> {
  const parsed = parseArgs(args, { maxPositionals: 1, allowDryRun: true, allowHooks: true });
  const target = path.resolve(parsed.directory ?? parsed.positionals[0] ?? process.cwd());
  const plan = await integrateProject(target, { dryRun: parsed.dryRun, hooks: parsed.hooks });
  for (const line of formatIntegrationPlan(plan, parsed.dryRun)) console.log(line);
}

function parseArgs(args: string[], options: ParseOptions): ParsedArgs {
  const parsed: ParsedArgs = { positionals: [], dryRun: false, fix: false, hooks: false };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--directory' || arg === '-d') {
      if (parsed.directory !== undefined) throw new Error('Directory was specified more than once.');
      const value = args[index + 1];
      if (!value || value.startsWith('-')) throw new Error(`${arg} requires a directory path.`);
      parsed.directory = value;
      index += 1;
    } else if (arg.startsWith('--directory=')) {
      if (parsed.directory !== undefined) throw new Error('Directory was specified more than once.');
      const value = arg.slice('--directory='.length);
      if (!value) throw new Error('--directory requires a directory path.');
      parsed.directory = value;
    } else if (arg === '--dry-run') {
      if (!options.allowDryRun) throw new Error('--dry-run is not supported by this command.');
      if (parsed.dryRun) throw new Error('--dry-run was specified more than once.');
      parsed.dryRun = true;
    } else if (arg === '--fix') {
      if (!options.allowFix) throw new Error('--fix is only supported by check.');
      if (parsed.fix) throw new Error('--fix was specified more than once.');
      parsed.fix = true;
    } else if (arg === '--hooks') {
      if (!options.allowHooks) throw new Error('--hooks is only supported by integrate.');
      if (parsed.hooks) throw new Error('--hooks was specified more than once.');
      parsed.hooks = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      parsed.positionals.push(arg);
      if (parsed.positionals.length > options.maxPositionals) {
        throw new Error(`Unexpected argument: ${arg}`);
      }
    }
  }

  if (parsed.directory !== undefined && parsed.positionals.length > 0) {
    throw new Error('Use either a positional directory or --directory, not both.');
  }
  return parsed;
}

function resolveDirectory(parsed: ParsedArgs): string {
  return path.resolve(parsed.directory ?? parsed.positionals[0] ?? 'ai');
}

function isDocumentKind(value: string | undefined): value is DocumentKind {
  return value === 'proposal' || value === 'note' || value === 'spec';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function printHelp(): void {
  console.log(`ai-pantry — add and check an AI planning structure in a repository

Usage:
  ai-pantry init [directory] [--dry-run]
  ai-pantry check [directory]
  ai-pantry next <proposal|note|spec> [directory]
  ai-pantry check [directory] --fix
  ai-pantry check [directory] --fix --dry-run
  ai-pantry integrate [directory] [--dry-run] [--hooks]
  ai-pantry --version

Options:
  -d, --directory <path>  Directory to create, check, or inspect (default: ai)
      --dry-run           Preview init files, or check --fix filename and reference changes
      --fix               Normalize category filename widths and update AI Markdown and HTML links
      --hooks             Add the check to an existing pre-commit or Husky hook manager
  -h, --help              Show this help

The check command validates numbered Markdown and HTML files in proposals/, notes/, and specs/. Prefixes use a consistent width per category, starting at three digits; check --fix adds leading zeros when a wider number requires it. The next command reports numbering problems and returns a number only when the sequence is valid. The integrate command detects project markers and adds a Node.js package script and dev dependency when package.json is present. Pass --hooks to wire the check into an existing pre-commit or Husky manager.`);
}
