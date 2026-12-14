import { randomUUID } from 'node:crypto';
import { access, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const DOCUMENT_KINDS = ['proposal', 'note', 'spec'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DIRECTORY_BY_KIND: Record<DocumentKind, string> = {
  proposal: 'proposals',
  note: 'notes',
  spec: 'specs',
};

export type NumberingIssue = {
  filePath?: string;
  message: string;
};

export type NumberedDocument = {
  fileName: string;
  digits: string;
  number: number;
  slug: string;
  extension: string;
};

export type NumberingScan = {
  directoryPath: string;
  checkedFiles: number;
  width: number;
  documents: NumberedDocument[];
  issues: NumberingIssue[];
  nextNumber?: number;
};

export type WidthFixResult = {
  renamed: Array<{ from: string; to: string }>;
  updatedReferences: string[];
};

/** Scan one category using the shared numbering rules used by check and next. */
export async function scanNumberedDocuments(
  aiDirectory: string,
  kind: DocumentKind,
): Promise<NumberingScan> {
  const directoryPath = path.join(path.resolve(aiDirectory), DIRECTORY_BY_KIND[kind]);
  let entries;
  try {
    entries = await readdir(directoryPath, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) {
      return {
        directoryPath,
        checkedFiles: 0,
        width: 3,
        documents: [],
        issues: [{ filePath: directoryPath, message: 'expected directory is missing' }],
      };
    }
    if (isNotDirectory(error)) {
      return {
        directoryPath,
        checkedFiles: 0,
        width: 3,
        documents: [],
        issues: [{ filePath: directoryPath, message: 'expected a directory but found a file in its path' }],
      };
    }
    throw error;
  }

  const fileNames = entries
    .filter((entry) => {
      if (!entry.isFile()) return false;
      const extension = path.extname(entry.name).toLowerCase();
      return ['.md', '.html'].includes(extension) && !/^readme\.(md|html)$/i.test(entry.name);
    })
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  const issues: NumberingIssue[] = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      filePath: path.join(directoryPath, entry.name),
      message: 'subdirectories are unsupported; category folders must be flat',
    }));
  const documents: NumberedDocument[] = [];

  for (const fileName of fileNames) {
    const filePath = path.join(directoryPath, fileName);
    const match = /^(\d+)-(.*)\.(md|html)$/i.exec(fileName);
    if (!match) {
      const hasNumericPrefix = /^\d+/.test(fileName);
      issues.push({
        filePath,
        message: hasNumericPrefix
          ? 'expected a dash and non-empty lowercase kebab-case slug after the number'
          : 'expected a numeric prefix of at least three digits, a dash, and a lowercase kebab-case slug',
      });
      continue;
    }

    const digits = match[1];
    const slug = match[2];
    const number = Number(digits);
    if (!Number.isSafeInteger(number) || number < 1) {
      issues.push({ filePath, message: 'number must be a positive safe integer' });
      continue;
    }

    if (!isValidSlug(slug)) {
      issues.push({
        filePath,
        message: 'slug must be a non-empty lowercase kebab-case slug using letters and digits separated by single hyphens',
      });
    }
    documents.push({ fileName, digits, number, slug, extension: path.extname(fileName) });
  }

  const width = Math.max(3, ...documents.map((document) => document.digits.length));
  for (const document of documents) {
    if (document.digits.length !== width) {
      issues.push({
        filePath: path.join(directoryPath, document.fileName),
        message: `numeric prefix has ${document.digits.length} digits; expected a consistent width of ${width}. Run check --fix to normalize filenames`,
      });
    }
  }

  const filesByNumber = new Map<number, string[]>();
  for (const document of documents) {
    const files = filesByNumber.get(document.number) ?? [];
    files.push(document.fileName);
    filesByNumber.set(document.number, files);
  }

  for (const [number, files] of filesByNumber) {
    if (files.length > 1) {
      for (const fileName of files) {
        issues.push({
          filePath: path.join(directoryPath, fileName),
          message: `duplicate number ${String(number).padStart(width, '0')} is also used by ${files.filter((other) => other !== fileName).join(', ')}`,
        });
      }
    }
  }

  const numbers = [...filesByNumber.keys()].sort((left, right) => left - right);
  let expected = 1;
  for (const number of numbers) {
    if (number > expected) {
      const missing = expected === number - 1
        ? String(expected).padStart(width, '0')
        : `${String(expected).padStart(width, '0')}–${String(number - 1).padStart(width, '0')}`;
      issues.push({
        filePath: directoryPath,
        message: `missing sequence number${expected === number - 1 ? '' : 's'} ${missing}`,
      });
    }
    expected = Math.max(expected, number + 1);
  }

  return {
    directoryPath,
    checkedFiles: fileNames.length,
    width,
    documents,
    issues,
    ...(issues.length === 0 ? { nextNumber: expected } : {}),
  };
}

/** Normalize shorter filename prefixes to the widest prefix found in each category. */
export async function fixNumberWidths(
  aiDirectory: string,
  options: { dryRun?: boolean } = {},
): Promise<WidthFixResult> {
  const root = path.resolve(aiDirectory);
  const scans = await Promise.all(DOCUMENT_KINDS.map((kind) => scanNumberedDocuments(root, kind)));
  const plans = scans.flatMap((scan) => scan.documents.flatMap((document) => {
    const targetName = `${String(document.number).padStart(scan.width, '0')}-${document.slug}${document.extension}`;
    if (targetName === document.fileName) return [];
    return [{
      from: path.join(scan.directoryPath, document.fileName),
      to: path.join(scan.directoryPath, targetName),
      fromName: document.fileName,
      toName: targetName,
    }];
  }));

  if (plans.length === 0) return { renamed: [], updatedReferences: [] };

  const movingPaths = new Set(plans.map((plan) => plan.from));
  const destinations = new Set<string>();
  for (const plan of plans) {
    if (destinations.has(plan.to)) {
      throw new Error(`Cannot fix numbering because multiple files would become ${plan.to}.`);
    }
    destinations.add(plan.to);
    if (await exists(plan.to) && !movingPaths.has(plan.to)) {
      throw new Error(`Cannot fix numbering because ${plan.to} already exists.`);
    }
  }

  const replacements = plans.map(({ fromName, toName }) => [fromName, toName] as const);
  const destinationBySource = new Map(plans.map((plan) => [plan.from, plan.to]));
  const contentFiles = await listContentFiles(root);
  const contentUpdates: Array<{ filePath: string; original: string; updated: string }> = [];
  for (const filePath of contentFiles) {
    const original = await readFile(filePath, 'utf8');
    let updated = original;
    for (const [fromName, toName] of replacements) {
      updated = updated.split(fromName).join(toName);
    }
    if (updated !== original) {
      contentUpdates.push({
        filePath: destinationBySource.get(filePath) ?? filePath,
        original,
        updated,
      });
    }
  }

  if (options.dryRun) {
    return {
      renamed: plans.map(({ from, to }) => ({ from, to })),
      updatedReferences: contentUpdates.map(({ filePath }) => filePath),
    };
  }

  const staged = plans.map((plan) => ({
    ...plan,
    temporary: path.join(path.dirname(plan.from), `.ai-pantry-fix-${randomUUID()}.tmp`),
  }));
  const movedToTemporary: typeof staged = [];
  try {
    for (const plan of staged) {
      await rename(plan.from, plan.temporary);
      movedToTemporary.push(plan);
    }
    for (const plan of staged) await rename(plan.temporary, plan.to);
  } catch (error) {
    await rollbackMoves(staged, movedToTemporary);
    throw error;
  }

  const writtenUpdates: typeof contentUpdates = [];
  try {
    for (const update of contentUpdates) {
      await writeFile(update.filePath, update.updated, 'utf8');
      writtenUpdates.push(update);
    }
  } catch (error) {
    for (const update of writtenUpdates.reverse()) {
      await writeFile(update.filePath, update.original, 'utf8');
    }
    await rollbackMoves(staged, staged);
    throw error;
  }

  return {
    renamed: plans.map(({ from, to }) => ({ from, to })),
    updatedReferences: contentUpdates.map(({ filePath }) => filePath),
  };
}

async function rollbackMoves(
  plans: Array<{ from: string; to: string; temporary: string }>,
  moved: Array<{ from: string; to: string; temporary: string }>,
): Promise<void> {
  for (const plan of [...moved].reverse()) {
    if (await exists(plan.to)) await rename(plan.to, plan.from);
    else if (await exists(plan.temporary)) await rename(plan.temporary, plan.from);
  }
  for (const plan of plans) {
    if (await exists(plan.temporary)) await rename(plan.temporary, plan.from);
  }
}

async function listContentFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const paths: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) paths.push(...await listContentFiles(entryPath));
    else if (entry.isFile() && ['.md', '.html'].includes(path.extname(entry.name).toLowerCase())) paths.push(entryPath);
  }
  return paths;
}

function isValidSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return hasErrorCode(error, 'ENOENT');
}

function isNotDirectory(error: unknown): boolean {
  return hasErrorCode(error, 'ENOTDIR');
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}
