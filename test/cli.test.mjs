import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const cliPath = path.resolve('dist/cli.js');

async function withTempDirectory(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-cli-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function runCli(args, cwd = process.cwd()) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8' });
}

test('help works after each command', () => {
  for (const args of [['init', '--help'], ['check', '--help'], ['next', 'proposal', '--help'], ['integrate', '--help']]) {
    const result = runCli(args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Usage:/);
    assert.match(result.stdout, /Markdown and HTML files/);
    assert.match(result.stdout, /AI Markdown and HTML links/);
    assert.equal(result.stderr, '');
  }
});

test('rejects duplicate directory options consistently without stack traces', async () => {
  await withTempDirectory(async (directory) => {
    const other = path.join(directory, 'other');
    for (const args of [
      ['init', '--directory', directory, '--directory', other],
      ['check', '--directory', directory, '-d', other],
      ['next', 'proposal', '-d', directory, '--directory', other],
    ]) {
      const result = runCli(args);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Directory was specified more than once/);
      assert.doesNotMatch(result.stderr, /at .*\.js:/);
    }
  });
});

test('rejects mixing positional and option directories consistently', async () => {
  await withTempDirectory(async (directory) => {
    const other = path.join(directory, 'other');
    for (const args of [
      ['init', directory, '--directory', other],
      ['check', directory, '--directory', other],
      ['next', 'proposal', directory, '--directory', other],
    ]) {
      const result = runCli(args);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Use either a positional directory or --directory, not both/);
    }
  });
});

test('prints package version', () => {
  const result = runCli(['--version']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
});
