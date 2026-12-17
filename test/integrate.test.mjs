import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const cliPath = path.resolve('dist/cli.js');

async function withTempDirectory(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-integrate-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function runCli(args, cwd, env = process.env) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, env, encoding: 'utf8' });
}

async function writePackage(directory, packageJson = { name: 'fixture', version: '1.0.0' }) {
  await writeFile(path.join(directory, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);
}

test('integrate --dry-run detects the package manager and leaves files unchanged', async () => {
  await withTempDirectory(async (directory) => {
    await writePackage(directory, { name: 'fixture', packageManager: 'pnpm@9.0.0' });
    await writeFile(path.join(directory, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
    const before = await readFile(path.join(directory, 'package.json'), 'utf8');

    const result = runCli(['integrate', directory, '--dry-run'], directory);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Detected: Node\.js/);
    assert.match(result.stdout, /pnpm add ai-pantry@\^1\.1\.0 as a dev dependency/);
    assert.match(result.stdout, /ai:check = ai-pantry check/);
    assert.match(result.stdout, /Dry run: no files were changed/);
    assert.equal(await readFile(path.join(directory, 'package.json'), 'utf8'), before);
  });
});

test('integrate installs ai-pantry with the detected package manager and adds a script', async () => {
  await withTempDirectory(async (directory) => {
    await writePackage(directory, { name: 'fixture', version: '1.0.0', scripts: { test: 'node --test' } });
    const binDirectory = path.join(directory, 'bin');
    const logPath = path.join(directory, 'manager-args.txt');
    await mkdir(binDirectory);
    const fakeNpm = path.join(binDirectory, 'npm');
    await writeFile(fakeNpm, '#!/bin/sh\nprintf "%s\\n" "$*" > "$AI_PANTRY_INSTALL_LOG"\n');
    await chmod(fakeNpm, 0o755);

    const result = runCli(['integrate', directory], directory, {
      ...process.env,
      PATH: `${binDirectory}${path.delimiter}${process.env.PATH ?? ''}`,
      AI_PANTRY_INSTALL_LOG: logPath,
    });

    assert.equal(result.status, 0, result.stderr);
    const installedArgs = await readFile(logPath, 'utf8');
    assert.match(installedArgs, /^install --save-dev ai-pantry@\^1\.1\.0/);
    const updated = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
    assert.equal(updated.scripts.test, 'node --test');
    assert.equal(updated.scripts['ai:check'], 'ai-pantry check');
  });
});

test('integrate does not overwrite an existing ai:check script', async () => {
  await withTempDirectory(async (directory) => {
    await writePackage(directory, { name: 'fixture', scripts: { 'ai:check': 'custom command' } });
    const result = runCli(['integrate', directory, '--dry-run'], directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already defines it as/);
  });
});

test('integrate --hooks adds a local pre-commit hook without replacing existing config', async () => {
  await withTempDirectory(async (directory) => {
    await writePackage(directory);
    const configPath = path.join(directory, '.pre-commit-config.yaml');
    const original = 'repos:\n  - repo: https://example.test/hooks\n    rev: v1\n    hooks:\n      - id: existing\nminimum_pre_commit_version: "3.0"\n';
    await writeFile(configPath, original);
    const binDirectory = path.join(directory, 'bin');
    await mkdir(binDirectory);
    const fakeNpm = path.join(binDirectory, 'npm');
    await writeFile(fakeNpm, '#!/bin/sh\nexit 0\n');
    await chmod(fakeNpm, 0o755);

    const result = runCli(['integrate', directory, '--hooks'], directory, {
      ...process.env,
      PATH: `${binDirectory}${path.delimiter}${process.env.PATH ?? ''}`,
    });

    assert.equal(result.status, 0, result.stderr);
    const updated = await readFile(configPath, 'utf8');
    assert.match(updated, /- id: existing/);
    assert.match(updated, /- id: ai-pantry-check[\s\S]*entry: npm run ai:check[\s\S]*language: system[\s\S]*pass_filenames: false/);
    assert.match(updated, /minimum_pre_commit_version: "3\.0"/);
  });
});

test('integrate --hooks appends the check to an existing Husky pre-commit file', async () => {
  await withTempDirectory(async (directory) => {
    await writePackage(directory);
    const huskyDirectory = path.join(directory, '.husky');
    await mkdir(huskyDirectory);
    const hookPath = path.join(huskyDirectory, 'pre-commit');
    await writeFile(hookPath, '#!/usr/bin/env sh\nexisting-command\n');
    const binDirectory = path.join(directory, 'bin');
    await mkdir(binDirectory);
    const fakeNpm = path.join(binDirectory, 'npm');
    await writeFile(fakeNpm, '#!/bin/sh\nexit 0\n');
    await chmod(fakeNpm, 0o755);

    const result = runCli(['integrate', directory, '--hooks'], directory, {
      ...process.env,
      PATH: `${binDirectory}${path.delimiter}${process.env.PATH ?? ''}`,
    });

    assert.equal(result.status, 0, result.stderr);
    const updated = await readFile(hookPath, 'utf8');
    assert.match(updated, /existing-command/);
    assert.match(updated, /npm run ai:check/);
  });
});

test('integrate --hooks reports conflicting hook managers instead of editing both', async () => {
  await withTempDirectory(async (directory) => {
    await writePackage(directory);
    await writeFile(path.join(directory, '.pre-commit-config.yaml'), 'repos: []\n');
    await mkdir(path.join(directory, '.husky'));
    const result = runCli(['integrate', directory, '--hooks', '--dry-run'], directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Multiple hook managers detected/);
    assert.equal(await readFile(path.join(directory, '.pre-commit-config.yaml'), 'utf8'), 'repos: []\n');
  });
});
