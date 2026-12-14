import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
    await addDocuments(directory, 'proposals', ['001-first.md', '002-second.html']);
    await addDocuments(directory, 'notes', ['001-first.md']);
    await addDocuments(directory, 'specs', ['001-first.md', '002-second.md', '003-third.md']);
    const result = await checkStructure(directory);
    assert.equal(result.checkedFiles, 6);
    assert.deepEqual(result.issues, []);
  });
});

test('requires every Markdown and HTML file to be numbered in the shared sequence', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', [
      '001-first.md',
      '002-second.html',
      'draft.md',
      'diagram.html',
    ]);
    const result = await checkStructure(directory);
    assert.equal(result.checkedFiles, 4);
    assert.equal(result.issues.filter((issue) => /expected a numeric prefix/.test(issue.message)).length, 2);
    assert.ok(result.issues.some((issue) => issue.filePath.endsWith('draft.md')));
    assert.ok(result.issues.some((issue) => issue.filePath.endsWith('diagram.html')));
    assert.deepEqual(result.issues.filter((issue) => /missing sequence/.test(issue.message)), []);
  });
});

test('detects duplicate numbers across Markdown and HTML files', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'notes', ['001-first.md', '001-copy.html']);
    const result = await checkStructure(directory);
    assert.equal(result.issues.filter((issue) => /duplicate number 001/.test(issue.message)).length, 2);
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
    assert.equal(result.issues.filter((issue) => /consistent width of 3/.test(issue.message)).length, 2);
    assert.equal(result.issues.filter((issue) => /expected a numeric prefix/.test(issue.message)).length, 1);
    assert.ok(result.issues.some((issue) => /prefix has 1 digits/.test(issue.message)));
  });
});

test('requires a dash and a lowercase kebab-case slug after the number', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'specs', [
      '001missing-dash.md',
      '002-.md',
      '003-Uppercase.md',
      '004-double--dash.md',
      '001-valid-slug.md',
    ]);
    const result = await checkStructure(directory);
    const slugIssues = result.issues.filter((issue) => /kebab-case slug/.test(issue.message));
    assert.equal(slugIssues.length, 4);
    assert.deepEqual(result.issues.filter((issue) => /missing sequence/.test(issue.message)), []);
  });
});

test('check --fix expands a category width and updates Markdown filename references', async () => {
  await withTempDirectory(async (directory) => {
    const aiDirectory = path.join(directory, 'ai');
    await addDocuments(aiDirectory, 'proposals', ['001-first.md', '002-second.md', '0003-third.html']);
    await mkdir(path.join(aiDirectory, 'notes'));
    await mkdir(path.join(aiDirectory, 'specs'));
    await writeFile(path.join(aiDirectory, 'proposals', '001-first.md'), '[Second](002-second.md)\n');
    const indexPath = path.join(aiDirectory, 'README.md');
    await writeFile(indexPath, '[First](./proposals/001-first.md) and 002-second.md\n');
    const htmlIndexPath = path.join(aiDirectory, 'index.html');
    await writeFile(htmlIndexPath, '<a href="./proposals/001-first.md">First</a>');

    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'check', 'ai', '--fix'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    await access(path.join(aiDirectory, 'proposals', '0001-first.md'));
    await access(path.join(aiDirectory, 'proposals', '0002-second.md'));
    await access(path.join(aiDirectory, 'proposals', '0003-third.html'));
    await assert.rejects(access(path.join(aiDirectory, 'proposals', '001-first.md')));
    assert.equal(await readFile(indexPath, 'utf8'), '[First](./proposals/0001-first.md) and 0002-second.md\n');
    assert.equal(await readFile(htmlIndexPath, 'utf8'), '<a href="./proposals/0001-first.md">First</a>');
    assert.equal(await readFile(path.join(aiDirectory, 'proposals', '0001-first.md'), 'utf8'), '[Second](0002-second.md)\n');
    assert.match(result.stdout, /Renamed .*001-first\.md -> .*0001-first\.md/);
    assert.match(result.stdout, /Updated filename references in .*README\.md/);
  });
});

test('check --fix --dry-run previews renames and reference updates without modifying files', async () => {
  await withTempDirectory(async (directory) => {
    const aiDirectory = path.join(directory, 'ai');
    await addDocuments(aiDirectory, 'proposals', ['001-first.md', '002-second.md', '0003-third.html']);
    await mkdir(path.join(aiDirectory, 'notes'));
    await mkdir(path.join(aiDirectory, 'specs'));
    const firstPath = path.join(aiDirectory, 'proposals', '001-first.md');
    const indexPath = path.join(aiDirectory, 'README.md');
    const htmlIndexPath = path.join(aiDirectory, 'index.html');
    await writeFile(firstPath, '[Second](002-second.md)\n');
    await writeFile(indexPath, '[First](./proposals/001-first.md) and 002-second.md\n');
    await writeFile(htmlIndexPath, '<a href="./proposals/001-first.md">First</a>');

    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'check', 'ai', '--fix', '--dry-run'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Would rename .*001-first\.md -> .*0001-first\.md/);
    assert.match(result.stdout, /Would rename .*002-second\.md -> .*0002-second\.md/);
    assert.match(result.stdout, /Would update filename references in .*README\.md/);
    assert.match(result.stdout, /Would update filename references in .*index\.html/);
    assert.match(result.stdout, /Dry run: no files were written\./);

    await access(firstPath);
    await access(path.join(aiDirectory, 'proposals', '002-second.md'));
    await assert.rejects(access(path.join(aiDirectory, 'proposals', '0001-first.md')));
    assert.equal(await readFile(firstPath, 'utf8'), '[Second](002-second.md)\n');
    assert.equal(await readFile(indexPath, 'utf8'), '[First](./proposals/001-first.md) and 002-second.md\n');
    assert.equal(await readFile(htmlIndexPath, 'utf8'), '<a href="./proposals/001-first.md">First</a>');
  });
});

test('check --dry-run without --fix is rejected with a clear message', async () => {
  await withTempDirectory(async (directory) => {
    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'check', '--dry-run'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--dry-run for check requires --fix/);
  });
});

test('check --fix refuses filename collisions without moving files', async () => {
  await withTempDirectory(async (directory) => {
    const aiDirectory = path.join(directory, 'ai');
    await addDocuments(aiDirectory, 'proposals', ['001-same.md', '0001-same.md']);
    await mkdir(path.join(aiDirectory, 'notes'));
    await mkdir(path.join(aiDirectory, 'specs'));
    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'check', 'ai', '--fix'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already exists/);
    await access(path.join(aiDirectory, 'proposals', '001-same.md'));
    await access(path.join(aiDirectory, 'proposals', '0001-same.md'));
  });
});

test('ignores README indexes and files outside the Markdown and HTML contract', async () => {
  await withTempDirectory(async (directory) => {
    await addDocuments(directory, 'proposals', ['README.md', 'README.html', '001-first.md', 'diagram.png']);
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

test('CLI check rejects nested directories without scanning their documents', async () => {
  await withTempDirectory(async (directory) => {
    const categoryPath = path.join(directory, 'ai', 'proposals');
    await mkdir(path.join(categoryPath, 'design'), { recursive: true });
    await writeFile(path.join(categoryPath, 'design', '001-nested.md'), '# Nested document\n');
    await mkdir(path.join(directory, 'ai', 'notes'));
    await mkdir(path.join(directory, 'ai', 'specs'));

    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'check'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ai\/proposals\/design: subdirectories are unsupported; category folders must be flat/);
    assert.doesNotMatch(result.stderr, /001-nested\.md/);
    assert.match(result.stderr, /Numbering check failed with 1 issue/);
  });
});
