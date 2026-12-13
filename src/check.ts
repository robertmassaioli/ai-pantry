import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const DOCUMENT_DIRECTORIES = ['proposals', 'notes', 'specs'] as const;

type DocumentDirectory = (typeof DOCUMENT_DIRECTORIES)[number];

type NumberedDocument = {
  fileName: string;
  number: number;
  digits: string;
};

export type CheckIssue = {
  filePath?: string;
  message: string;
};

export type CheckResult = {
  checkedFiles: number;
  issues: CheckIssue[];
};

/** Check numbering in the proposals, notes, and specs folders under an AI directory. */
export async function checkStructure(aiDirectory: string): Promise<CheckResult> {
  const root = path.resolve(aiDirectory);
  const result: CheckResult = { checkedFiles: 0, issues: [] };

  try {
    const rootStat = await stat(root);
    if (!rootStat.isDirectory()) {
      result.issues.push({ filePath: root, message: 'AI directory path is not a directory' });
      return result;
    }
  } catch (error) {
    if (isMissing(error)) {
      result.issues.push({ filePath: root, message: 'AI directory does not exist' });
      return result;
    }
    throw error;
  }

  for (const directory of DOCUMENT_DIRECTORIES) {
    await checkDocumentDirectory(root, directory, result);
  }

  return result;
}

async function checkDocumentDirectory(
  root: string,
  directory: DocumentDirectory,
  result: CheckResult,
): Promise<void> {
  const directoryPath = path.join(root, directory);
  let entries;
  try {
    entries = await readdir(directoryPath, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) {
      result.issues.push({ filePath: directoryPath, message: 'expected directory is missing' });
      return;
    }
    throw error;
  }

  const documents = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md') && entry.name.toLowerCase() !== 'readme.md')
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  result.checkedFiles += documents.length;

  const numbered: NumberedDocument[] = [];
  for (const fileName of documents) {
    const filePath = path.join(directoryPath, fileName);
    const match = /^(\d+)(?=-|\.md$)/i.exec(fileName);
    if (!match) {
      result.issues.push({
        filePath,
        message: 'expected a zero-padded number (at least three digits) at the start of the filename',
      });
      continue;
    }

    const digits = match[1];
    const number = Number(digits);
    if (!Number.isSafeInteger(number) || number < 1) {
      result.issues.push({ filePath, message: 'number must be a positive safe integer' });
      continue;
    }

    const canonical = String(number).padStart(3, '0');
    if (digits !== canonical) {
      result.issues.push({
        filePath,
        message: `number must be written as ${canonical} (at least three digits, zero-padded on the left)`,
      });
    }
    numbered.push({ fileName, number, digits });
  }

  const filesByNumber = new Map<number, string[]>();
  for (const document of numbered) {
    const files = filesByNumber.get(document.number) ?? [];
    files.push(document.fileName);
    filesByNumber.set(document.number, files);
  }

  for (const [number, files] of filesByNumber) {
    if (files.length > 1) {
      for (const fileName of files) {
        result.issues.push({
          filePath: path.join(directoryPath, fileName),
          message: `duplicate number ${String(number).padStart(3, '0')} is also used by ${files.filter((other) => other !== fileName).join(', ')}`,
        });
      }
    }
  }

  const numbers = [...filesByNumber.keys()].sort((left, right) => left - right);
  let expected = 1;
  for (const number of numbers) {
    if (number > expected) {
      const missing = expected === number - 1
        ? String(expected).padStart(3, '0')
        : `${String(expected).padStart(3, '0')}–${String(number - 1).padStart(3, '0')}`;
      result.issues.push({
        filePath: directoryPath,
        message: `missing sequence number${expected === number - 1 ? '' : 's'} ${missing}`,
      });
    }
    expected = Math.max(expected, number + 1);
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
