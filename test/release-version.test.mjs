import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { releaseVersionForRun, setReleaseVersion } from '../scripts/set-release-version.mjs';

test('uses the package major and workflow run number for the release version', () => {
  assert.equal(releaseVersionForRun('1.0.0', 4), '1.4.0');
  assert.equal(releaseVersionForRun('2.8.7', '19'), '2.19.0');
});

test('rejects invalid package versions and run numbers', () => {
  assert.throws(() => releaseVersionForRun('1.0', 4), /Invalid package version/);
  assert.throws(() => releaseVersionForRun('1.0.0', 0), /positive safe integer/);
  assert.throws(() => releaseVersionForRun('1.0.0', '4.2'), /positive safe integer/);
});

test('updates package.json and both package-lock version fields', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ai-pantry-release-version-'));
  try {
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'example', version: '1.0.0' }));
    await writeFile(path.join(root, 'package-lock.json'), JSON.stringify({
      name: 'example',
      version: '1.0.0',
      lockfileVersion: 3,
      packages: { '': { name: 'example', version: '1.0.0' } },
    }));

    assert.equal(await setReleaseVersion(root, 4), '1.4.0');
    const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    const packageLock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
    assert.equal(packageJson.version, '1.4.0');
    assert.equal(packageLock.version, '1.4.0');
    assert.equal(packageLock.packages[''].version, '1.4.0');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
