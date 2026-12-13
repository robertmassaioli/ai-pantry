import { readdir } from 'node:fs/promises';
import path from 'node:path';

export type DocumentKind = 'proposal' | 'note' | 'spec';

const DIRECTORY_BY_KIND: Record<DocumentKind, string> = {
  proposal: 'proposals',
  note: 'notes',
  spec: 'specs',
};

/** Return the next number only when the existing sequence is valid and contiguous. */
export async function getNextNumber(aiDirectory: string, kind: DocumentKind): Promise<number> {
  const directory = path.join(path.resolve(aiDirectory), DIRECTORY_BY_KIND[kind]);
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) return 1;
    throw error;
  }

  const usedNumbers = new Set<number>();
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md') || entry.name.toLowerCase() === 'readme.md') {
      continue;
    }
    const match = /^(\d+)(?=-|\.md$)/i.exec(entry.name);
    if (!match) {
      throw new Error(`${directoryNameFor(kind)}/${entry.name} is not numbered; fix the numbering before requesting the next number.`);
    }
    const digits = match[1];
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new Error(`${directoryNameFor(kind)}/${entry.name} does not have a valid positive sequence number.`);
    }
    const canonical = String(number).padStart(3, '0');
    if (digits !== canonical) {
      throw new Error(`${directoryNameFor(kind)}/${entry.name} must use ${canonical}; fix the numbering before requesting the next number.`);
    }
    if (usedNumbers.has(number)) {
      throw new Error(`Duplicate ${kind} number ${canonical}; fix the numbering before requesting the next number.`);
    }
    usedNumbers.add(number);
  }

  const numbers = [...usedNumbers].sort((left, right) => left - right);
  let expected = 1;
  for (const number of numbers) {
    if (number !== expected) {
      throw new Error(`Numbering gap in ${directoryNameFor(kind)}/: missing ${String(expected).padStart(3, '0')}; fix the gap before requesting the next number.`);
    }
    expected += 1;
  }
  return expected;
}

function directoryNameFor(kind: DocumentKind): string {
  return DIRECTORY_BY_KIND[kind];
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
