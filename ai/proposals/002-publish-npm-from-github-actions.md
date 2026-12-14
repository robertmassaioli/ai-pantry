# 002: Publish npm releases from successful main builds

**Status:** Accepted

**Scope:** This proposal defines the initial npm release and automatic npm publishing for `ai-pantry` after successful CI runs on `main`.

## Context

`ai-pantry@1.0.0` has been published to npm. npm's trusted publisher is configured for GitHub Actions repository `robertmassaioli/ai-pantry`, workflow file `publish.yml`, GitHub environment `main`, with direct `npm publish` allowed. The repository also has a GitHub Actions environment named `main`.

The requested release version uses the dedicated publishing workflow's run number as the minor version. The version format is `<major>.<publish-workflow-run-number>.0`. The major comes from the checked-in package version. The first publishing workflow run therefore produces `1.1.0`; subsequent runs continue with `1.2.0`, `1.3.0`, and so on. Failed main CI runs can consume publisher workflow run numbers even though they do not publish, so gaps are possible.

## Goals

- Publish automatically after CI succeeds for a push to `main`.
- Never publish pull request builds or failed main builds.
- Use npm trusted publishing with OIDC and no long-lived npm write token.
- Test the exact generated package version before publishing.
- Keep package metadata, a Git tag, and a GitHub Release for each npm version.
- Make retries idempotent and prevent publishing an existing name/version pair twice.

## Non-goals

- Publishing every pull request or every failed CI run.
- Automatically choosing or incrementing the major version.
- Publishing prereleases or changing npm dist-tags separately from `npm publish`.
- Replacing the existing CI workflow.

## Release workflow

Add `.github/workflows/publish.yml` using the `workflow_run` event for completed runs of the existing `CI` workflow on `main`. The publish job must additionally require that the completed CI run succeeded and was caused by a `push` event. It checks out the exact CI-tested commit from `workflow_run.head_sha`; it does not consume artifacts from the upstream workflow.

The publishing job uses the GitHub-hosted Ubuntu runner, the `main` environment, and minimal required permissions: `id-token: write` for npm OIDC, and `contents: write` to commit the release metadata and create the tag and GitHub Release. It is serialized to avoid overlapping releases.

For each publishing workflow run:

1. Calculate `<major>.<github.run_number>.0` using the major from the source `package.json` and the publishing workflow's run number.
2. Update `package.json` and `package-lock.json` to that version.
3. Install with `npm ci`, run `npm run test:package`, and verify the packed CLI reports the package version.
4. Confirm `main` still points to the exact CI-tested source commit. If newer source has landed, stop rather than publishing a stale build.
5. Commit the versioned manifests to `main` and create a matching `v<version>` Git tag.
6. Check whether the exact version is already on npm. If it is absent, publish with `npm publish` through trusted publishing. If it already exists, skip the duplicate publish.
7. Create a GitHub Release from the tag if one does not already exist.

The release metadata commit and tag are created before npm publication. If publication fails, rerunning the same publisher workflow run keeps the same run number and can publish the version from its existing tag. If npm publication succeeds but GitHub Release creation fails, a retry skips the already-published npm version and completes the release record.

## Version-number behavior

`github.run_number` belongs to `publish.yml`, not `ci.yml`. The workflow only triggers for completed CI runs on `main`; pull request runs do not consume publish workflow run numbers. A failed CI run on `main` does create a completed-workflow event and therefore can consume a publish workflow run number, but its publish job is skipped. The next successful release can consequently skip a minor number. A rerun of the same publishing workflow run retains the same run number and version.

The checked-in package major controls the major component. To start a new major line, update the major version in `package.json`; the publisher continues using its increasing run number for the minor component.

## Security and operational considerations

- The npm trusted publisher must match GitHub user or organization `robertmassaioli`, repository `ai-pantry`, filename `publish.yml`, and environment `main`. The workflow file must remain in `.github/workflows/` and keep that filename.
- The publisher must allow direct `npm publish`; it does not need npm dist-tag management permission because `npm publish` sets the default `latest` tag.
- Use Node.js 24 and npm 11.21.3. npm trusted publishing requires Node 22.14.0 or newer, npm 11.5.1 or newer, and the `id-token: write` permission.
- Use a GitHub-hosted runner. npm trusted publishing does not currently support self-hosted runners.
- Never run the publishing job for pull request events. Check both the upstream conclusion and its event type, and build from the exact upstream commit without using artifacts.
- If branch protection prevents the release workflow from pushing its version commit or tag, the job must fail before npm publication. Do not bypass branch protection.
- npm name/version pairs cannot be republished. Registry checks and rerun handling must preserve this rule.
- The npm package's `repository.url` must continue to match this GitHub repository.

## Validation and exit criteria

- A successful CI push to `main` triggers exactly one publishing workflow run.
- Pull request runs and failed CI runs cannot publish.
- The package, lockfile, packed package, and installed CLI all report the computed `<major>.<run_number>.0` version.
- A successful run publishes the version, pushes the matching version-manifest commit and Git tag, and creates a GitHub Release.
- Re-running a release does not attempt to publish an existing npm version again.
- Workflow configuration matches the npm trusted publisher, including the `main` GitHub environment.

## References

- [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
- [npm package publishing](https://docs.npmjs.com/cli/v12/commands/npm-publish/)
- [npm provenance statements](https://docs.npmjs.com/generating-provenance-statements/)
- [GitHub Actions `workflow_run` event and branch filters](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- [GitHub Actions contexts, including `github.run_number`](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts)
