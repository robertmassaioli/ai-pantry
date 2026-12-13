import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { initStructure } from '../dist/init.js';

async function withTempDirectory(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('creates the default AI structure and useful starter content', async () => {
  await withTempDirectory(async (directory) => {
    const target = path.join(directory, 'ai');
    const result = await initStructure(target);
    assert.equal(result.created.length, 5);
    assert.equal(result.skipped.length, 0);
    assert.match(await readFile(path.join(target, 'README.md'), 'utf8'), /Project brief/);
    assert.match(await readFile(path.join(target, 'project-brief.md'), 'utf8'), /## Goals/);
    await access(path.join(target, 'proposals', 'README.md'));
    await assert.rejects(access(path.join(target, 'proposals', '001-project-type-detection-and-tool-integration.md')));
    await access(path.join(target, 'notes', 'README.md'));
    await access(path.join(target, 'specs', 'README.md'));
  });
});

test('CLI defaults to ai/', async () => {
  await withTempDirectory(async (directory) => {
    const cliPath = path.resolve('dist/cli.js');
    const result = spawnSync(process.execPath, [cliPath, 'init'], { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    await access(path.join(directory, 'ai', 'README.md'));
    await assert.rejects(access(path.join(directory, 'ai-planning')));
  });
});

test('can use another directory name', async () => {
  await withTempDirectory(async (directory) => {
    const target = path.join(directory, 'ai-proposals');
    await initStructure(target);
    assert.match(await readFile(path.join(target, 'README.md'), 'utf8'), /^# ai-proposals/);
  });
});

test('is idempotent and never overwrites existing files', async () => {
  await withTempDirectory(async (directory) => {
    const target = path.join(directory, 'ai');
    await initStructure(target);
    const readme = path.join(target, 'README.md');
    await writeFile(readme, 'my existing content');
    const result = await initStructure(target);
    assert.equal(await readFile(readme, 'utf8'), 'my existing content');
    assert.equal(result.skipped.length, 5);
    assert.equal(result.created.length, 0);
  });
});

test('dry run reports intended files without creating them', async () => {
  await withTempDirectory(async (directory) => {
    const target = path.join(directory, 'ai');
    const result = await initStructure(target, { dryRun: true });
    assert.equal(result.created.length, 5);
    await assert.rejects(access(target));
  });
});

test('dry run identifies existing files as preserved', async () => {
  await withTempDirectory(async (directory) => {
    const target = path.join(directory, 'ai');
    await mkdir(target);
    await writeFile(path.join(target, 'README.md'), 'keep me');
    const result = await initStructure(target, { dryRun: true });
    assert.equal(result.skipped.length, 1);
    assert.equal(result.created.length, 4);
    assert.equal(await readFile(path.join(target, 'README.md'), 'utf8'), 'keep me');
  });
});
