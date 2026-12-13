#!/usr/bin/env node
import path from 'node:path';
import { checkStructure } from './check.js';
import { initStructure } from './init.js';
import { getNextNumber, type DocumentKind } from './next.js';

const args = process.argv.slice(2);
const command = args[0];

if (command === '--help' || command === '-h' || command === undefined) {
  printHelp();
} else if (command === 'init') {
  await runInit(args.slice(1));
} else if (command === 'check') {
  await runCheck(args.slice(1));
} else if (command === 'next') {
  await runNext(args.slice(1));
} else {
  console.error(`Unknown command: ${command}\n`);
  printHelp();
  process.exitCode = 1;
}

async function runNext(nextArgs: string[]): Promise<void> {
  const kindArg = nextArgs[0];
  if (kindArg === '--help' || kindArg === '-h') {
    printHelp();
    return;
  }
  if (!isDocumentKind(kindArg)) {
    console.error('Choose one document kind: proposal, note, or spec.');
    process.exitCode = 1;
    return;
  }

  let directory = 'ai';
  let directorySet = false;
  for (let index = 1; index < nextArgs.length; index += 1) {
    const arg = nextArgs[index];
    if (arg === '--directory' || arg === '-d') {
      const next = nextArgs[index + 1];
      if (!next || next.startsWith('-')) {
        console.error(`${arg} requires a directory path.`);
        process.exitCode = 1;
        return;
      }
      directory = next;
      directorySet = true;
      index += 1;
    } else if (arg.startsWith('-')) {
      console.error(`Unknown option: ${arg}`);
      process.exitCode = 1;
      return;
    } else if (!directorySet) {
      directory = arg;
      directorySet = true;
    } else {
      console.error(`Unexpected argument: ${arg}`);
      process.exitCode = 1;
      return;
    }
  }

  let number: number;
  try {
    number = await getNextNumber(directory, kindArg);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  console.log(`Next ${kindArg} number: ${String(number).padStart(3, '0')}`);
}

function isDocumentKind(value: string | undefined): value is DocumentKind {
  return value === 'proposal' || value === 'note' || value === 'spec';
}

async function runCheck(checkArgs: string[]): Promise<void> {
  let directory = 'ai';
  let directorySet = false;

  for (let index = 0; index < checkArgs.length; index += 1) {
    const arg = checkArgs[index];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      return;
    }
    if (arg === '--directory' || arg === '-d') {
      const next = checkArgs[index + 1];
      if (!next || next.startsWith('-')) {
        throw new Error(`${arg} requires a directory path.`);
      }
      directory = next;
      directorySet = true;
      index += 1;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!directorySet) {
      directory = arg;
      directorySet = true;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  const root = path.resolve(directory);
  const result = await checkStructure(root);
  if (result.issues.length === 0) {
    console.log(`Numbering check passed: ${result.checkedFiles} document(s) checked in ${path.relative(process.cwd(), root) || '.'}.`);
    return;
  }

  for (const issue of result.issues) {
    const location = issue.filePath ? path.relative(process.cwd(), issue.filePath) : directory;
    console.error(`${location}: ${issue.message}`);
  }
  console.error(`Numbering check failed with ${result.issues.length} issue(s).`);
  process.exitCode = 1;
}

async function runInit(initArgs: string[]): Promise<void> {
  let directory = 'ai';
  let dryRun = false;
  let directorySet = false;

  for (let index = 0; index < initArgs.length; index += 1) {
    const arg = initArgs[index];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      return;
    } else if (arg === '--directory' || arg === '-d') {
      const next = initArgs[index + 1];
      if (!next || next.startsWith('-')) {
        throw new Error(`${arg} requires a directory path.`);
      }
      directory = next;
      directorySet = true;
      index += 1;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!directorySet) {
      directory = arg;
      directorySet = true;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  const result = await initStructure(path.resolve(directory), { dryRun });
  for (const file of result.created) {
    console.log(`${dryRun ? 'Would create' : 'Created'} ${path.relative(process.cwd(), file) || '.'}`);
  }
  for (const file of result.skipped) {
    console.log(`Kept existing ${path.relative(process.cwd(), file)}`);
  }
  if (dryRun) console.log('Dry run: no files were written.');
}

function printHelp(): void {
  console.log(`ai-pantry — add and check an AI planning structure in a repository\n\nUsage:\n  ai-pantry init [directory] [--dry-run]\n  ai-pantry check [directory]\n  ai-pantry next <proposal|note|spec> [directory]\n  ai-pantry init --directory <directory> [--dry-run]\n  ai-pantry check --directory <directory>\n  ai-pantry next <proposal|note|spec> --directory <directory>\n\nOptions:\n  -d, --directory <path>  Directory to create, check, or inspect (default: ai)\n      --dry-run           Show the files that would be created by init\n  -h, --help              Show this help\n\nThe check command validates numbered Markdown files in proposals/, notes/, and specs/. The next command reports numbering problems and returns a number only when the sequence is valid.`);
}
