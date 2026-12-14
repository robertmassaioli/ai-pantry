import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function releaseVersionForRun(packageVersion, runNumber) {
  const match = /^(0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/.exec(packageVersion);
  if (!match) throw new Error(`Invalid package version: ${packageVersion}`);

  const normalizedRunNumber = String(runNumber);
  if (!/^[1-9]\d*$/.test(normalizedRunNumber) || !Number.isSafeInteger(Number(normalizedRunNumber))) {
    throw new Error(`GitHub Actions run number must be a positive safe integer: ${runNumber}`);
  }

  return `${match[1]}.${normalizedRunNumber}.0`;
}

export async function setReleaseVersion(packageDirectory, runNumber) {
  const root = path.resolve(packageDirectory);
  const packagePath = path.join(root, 'package.json');
  const lockPath = path.join(root, 'package-lock.json');
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8'));
  const packageLock = JSON.parse(await readFile(lockPath, 'utf8'));
  const version = releaseVersionForRun(packageJson.version, runNumber);

  packageJson.version = version;
  packageLock.version = version;
  if (packageLock.packages?.['']) packageLock.packages[''].version = version;

  await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
  await writeFile(lockPath, `${JSON.stringify(packageLock, null, 2)}\n`);
  return version;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const printOnly = process.argv[2] === '--print';
  const runNumber = process.argv[printOnly ? 3 : 2] ?? process.env.GITHUB_RUN_NUMBER;
  if (!runNumber) throw new Error('Provide the GitHub Actions run number as an argument or GITHUB_RUN_NUMBER.');
  if (printOnly) {
    const packageJson = JSON.parse(await readFile(path.join(process.cwd(), 'package.json'), 'utf8'));
    console.log(releaseVersionForRun(packageJson.version, runNumber));
  } else {
    console.log(await setReleaseVersion(process.cwd(), runNumber));
  }
}
