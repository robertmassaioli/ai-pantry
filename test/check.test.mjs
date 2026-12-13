import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { checkStructure } from '../dist/check.js';

async function withTempDirectory(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-check-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function addDocuments(root, folder, names) {
  const directory = path.join(root, folder);
  await mkdir(directory, { recursive: true });
  await Promise.all(names.map((name) => writeFile(path.join(directory, name), '# Document\n')));
}

test('accepts sequential, zero-padded documents independently in each folder', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', ['001-first.md', '002-second.md']);
    await addDocuments(directory, 'notes', ['001-first.md']);
    await addDocuments(directory, 'specs', ['001-first.md', '002-second.md', '003-third.md']);
    const result = await checkStructure(directory);
    assert.equal(result.checkedFiles, 6);
    assert.deepEqual(result.issues, []);
  });
});

test('reports when the AI directory is missing', async () => {
  await withTempDirectory(async (directory) => {
    const result = await checkStructure(path.join(directory, 'ai'));
    assert.equal(result.issues.length, 1);
    assert.match(result.issues[0].message, /AI directory does not exist/);
  });
});

test('reports numbering gaps and numbering that does not start at one', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', ['002-second.md', '004-fourth.md']);
    const result = await checkStructure(directory);
    assert.equal(result.issues.filter((issue) => /missing sequence/.test(issue.message)).length, 2);
    assert.match(result.issues[0].message, /001/);
    assert.match(result.issues[1].message, /003/);
  });
});

test('reports duplicate numbers', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'notes', ['001-first.md', '001-copy.md']);
    const result = await checkStructure(directory);
    assert.equal(result.issues.filter((issue) => /duplicate number/.test(issue.message)).length, 2);
  });
});

test('rejects filenames with fewer than three digits or without a number', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'specs', ['1-short.md', '02-short.md', 'un-numbered.md']);
    const result = await checkStructure(directory);
    assert.equal(result.issues.filter((issue) => /must be written as/.test(issue.message)).length, 2);
    assert.equal(result.issues.filter((issue) => /zero-padded number/.test(issue.message)).length, 1);
    assert.ok(result.issues.some((issue) => /must be written as 001/.test(issue.message)));
  });
});

test('ignores README indexes and non-Markdown files', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', ['README.md', '001-first.md', 'diagram.png']);
    await mkdir(path.join(directory, 'notes'));
    await mkdir(path.join(directory, 'specs'));
    const result = await checkStructure(directory);
    assert.equal(result.checkedFiles, 1);
    assert.deepEqual(result.issues, []);
  });
});

test('CLI check returns a failing exit code when numbering is invalid', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'ai/proposals', ['001-first.md', '003-third.md']);
    await mkdir(path.join(directory, 'ai', 'notes'));
    await mkdir(path.join(directory, 'ai', 'specs'));
    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'check'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing sequence number 002/);
    await access(path.join(directory, 'ai', 'proposals', '001-first.md'));
  });
});
