import path from 'node:path';
import { scanNumberedDocuments, type DocumentKind } from './numbering.js';

export type { DocumentKind } from './numbering.js';

export type NextNumber = { number: number; width: number };

/** Return the next number only when the existing sequence is valid and contiguous. */
export async function getNextNumber(aiDirectory: string, kind: DocumentKind): Promise<NextNumber> {
  const scan = await scanNumberedDocuments(path.resolve(aiDirectory), kind);
  if (scan.issues.length > 0 || scan.nextNumber === undefined) {
    const details = scan.issues.map((issue) => {
      const location = issue.filePath ? path.relative(process.cwd(), issue.filePath) : scan.directoryPath;
      return `${location}: ${issue.message}`;
    });
    throw new Error(details.join('\n') || 'Could not determine the next sequence number.');
  }
  return { number: scan.nextNumber, width: scan.width };
}
