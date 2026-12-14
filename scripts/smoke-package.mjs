import assert from 'node:assert/strict';
import { access, mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-package-'));

try {
  const packResult = run('npm', ['pack', '--json', '--pack-destination', temporaryRoot], projectRoot);
  assert.equal(packResult.status, 0, packResult.stderr);
  const [packageInfo] = JSON.parse(packResult.stdout);
  assert.ok(packageInfo.files.some((file) => file.path === 'dist/cli.js'), 'tarball includes the CLI entry point');
  assert.ok(packageInfo.files.some((file) => file.path === 'LICENSE'), 'tarball includes the license');

  const installRoot = path.join(temporaryRoot, 'install');
  await mkdir(installRoot);
  const tarballPath = path.join(temporaryRoot, packageInfo.filename);
  const installResult = run('npm', ['install', '--ignore-scripts', '--prefix', installRoot, tarballPath], projectRoot);
  assert.equal(installResult.status, 0, installResult.stderr);
  await access(path.join(installRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'ai-pantry.cmd' : 'ai-pantry'));

  const helpResult = run('npm', ['exec', '--prefix', installRoot, '--', 'ai-pantry', '--help'], projectRoot);
  assert.equal(helpResult.status, 0, helpResult.stderr);
  assert.match(helpResult.stdout, /Usage:/);

  const versionResult = run('npm', ['exec', '--prefix', installRoot, '--', 'ai-pantry', '--version'], projectRoot);
  assert.equal(versionResult.status, 0, versionResult.stderr);
  assert.equal(versionResult.stdout.trim(), packageInfo.version);

  const aiDirectory = path.join(temporaryRoot, 'sample-ai');
  const initResult = run('npm', ['exec', '--prefix', installRoot, '--', 'ai-pantry', 'init', aiDirectory], projectRoot);
  assert.equal(initResult.status, 0, initResult.stderr);
  const checkResult = run('npm', ['exec', '--prefix', installRoot, '--', 'ai-pantry', 'check', aiDirectory], projectRoot);
  assert.equal(checkResult.status, 0, checkResult.stderr);
  const nextResult = run('npm', ['exec', '--prefix', installRoot, '--', 'ai-pantry', 'next', 'proposal', aiDirectory], projectRoot);
  assert.equal(nextResult.status, 0, nextResult.stderr);
  assert.match(nextResult.stdout, /Next proposal number: 001/);

  console.log(`Package smoke test passed for ${packageInfo.filename}.`);
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}

function run(command, args, cwd) {
  return spawnSync(command, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
}
