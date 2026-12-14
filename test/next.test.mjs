import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { getNextNumber } from '../dist/next.js';

async function withTempDirectory(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-next-'));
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

test('returns 001 for an existing empty category', async () => {
  await withTempDirectory(async (directory) => {
    for (const [kind, folder] of [['proposal', 'proposals'], ['note', 'notes'], ['spec', 'specs']]) {
      await mkdir(path.join(directory, folder));
      assert.deepEqual(await getNextNumber(directory, kind), { number: 1, width: 3 });
    }
  });
});

test('returns the next number after each kind’s contiguous sequence', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', ['001-first.md', '002-second.md']);
    await addDocuments(directory, 'notes', ['001-first.md']);
    await addDocuments(directory, 'specs', ['001-first.md', '002-second.md', '003-third.md']);
    assert.deepEqual(await getNextNumber(directory, 'proposal'), { number: 3, width: 3 });
    assert.deepEqual(await getNextNumber(directory, 'note'), { number: 2, width: 3 });
    assert.deepEqual(await getNextNumber(directory, 'spec'), { number: 4, width: 3 });
  });
});

test('supports a custom AI directory', async () => {
  await withTempDirectory(async (directory) => {
    const custom = path.join(directory, 'planning');
    await addDocuments(custom, 'proposals', ['001-first.md']);
    assert.deepEqual(await getNextNumber(custom, 'proposal'), { number: 2, width: 3 });
  });
});

test('uses a category’s expanded numeric width for the next number', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', ['0001-first.md', '0002-second.md']);
    assert.deepEqual(await getNextNumber(directory, 'proposal'), { number: 3, width: 4 });
    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'next', 'proposal', directory], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Next proposal number: 0003/);
  });
});

test('rejects a missing category directory', async () => {
  await withTempDirectory(async (directory) => {
    await assert.rejects(getNextNumber(directory, 'proposal'), /expected directory is missing/);
  });
});

test('rejects gaps, duplicates, unpadded numbers, and unnumbered documents', async (t) => {
  const cases = [
    { files: ['001-first.md', '003-third.md'], message: /missing sequence number 002/ },
    { files: ['001-first.md', '001-copy.md'], message: /duplicate number 001/ },
    { files: ['1-first.md'], message: /consistent width of 3/ },
    { files: ['001.md'], message: /kebab-case slug/ },
    { files: ['001-bad_slug.md'], message: /kebab-case slug/ },
    { files: ['first.md'], message: /numeric prefix/ },
  ];
  for (const item of cases) {
    await t.test(item.files.join(', '), async () => {
      await withTempDirectory(async (directory) => {
        await addDocuments(directory, 'notes', item.files);
        await assert.rejects(getNextNumber(directory, 'note'), item.message);
      });
    });
  }
});

test('CLI prints no candidate when the sequence is invalid', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'ai/proposals', ['001-first.md', '003-third.md']);
    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'next', 'proposal'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /missing sequence number 002/);
    assert.doesNotMatch(result.stderr, /at .*\.js:/);
  });
});

test('CLI next rejects nested directories without suggesting a number', async () => {
  await withTempDirectory(async (directory) => {
    const nestedPath = path.join(directory, 'ai', 'proposals', 'design');
    await mkdir(nestedPath, { recursive: true });
    await writeFile(path.join(nestedPath, '001-nested.md'), '# Nested document\n');

    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'next', 'proposal'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /ai\/proposals\/design: subdirectories are unsupported; category folders must be flat/);
    assert.doesNotMatch(result.stderr, /001-nested\.md/);
  });
});

test('help works after a next kind', async () => {
  const cliPath = path.resolve('dist/cli.js');
  const result = spawnSync(process.execPath, [cliPath, 'next', 'proposal', '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:/);
});
