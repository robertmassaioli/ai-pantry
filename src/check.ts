import { stat } from 'node:fs/promises';
import path from 'node:path';
import { DOCUMENT_KINDS, scanNumberedDocuments, type NumberingIssue } from './numbering.js';

export type CheckIssue = NumberingIssue;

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

  for (const kind of DOCUMENT_KINDS) {
    const scan = await scanNumberedDocuments(root, kind);
    result.checkedFiles += scan.checkedFiles;
    result.issues.push(...scan.issues);
  }

  return result;
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
