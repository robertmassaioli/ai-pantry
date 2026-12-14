# 002: Publish npm releases from GitHub Actions

**Status:** Proposed

**Scope:** This proposal covers publishing `ai-pantry` to npm and then using a dedicated GitHub Actions workflow for subsequent releases.

## Context

`ai-pantry` is already configured as an npm package and has CI that builds and tests it. The repository does not yet have a release workflow. Publishing from GitHub should avoid storing a long-lived npm write token and should produce an npm package whose version can be tied to a deliberate release run.

The requested version scheme is to use the release workflow's GitHub Actions run number as the npm package's minor version. For the current major version, the first workflow run would publish `1.1.0`, the second `1.2.0`, and so on. The workflow run number is specific to one workflow; rerunning a run keeps the same number, while a new run gets the next number.

## Goals

- Publish `ai-pantry` to npm from GitHub Actions after a one-time initial npm publication and publisher setup.
- Authenticate GitHub Actions to npm with OpenID Connect trusted publishing, without a long-lived npm write token.
- Run the repository's tests and package smoke test before publishing.
- Set the published package version to `<major>.<github.run_number>.0`.
- Keep a Git tag and GitHub Release for each published version so the published package can be traced to source.
- Make retries safe and prevent accidental duplicate publication.

## Non-goals

- Publishing every commit or pull request automatically.
- Automatically choosing or incrementing the major version.
- Publishing prereleases or maintaining `next`, `beta`, or other npm dist-tags in the first iteration.
- Replacing the existing CI workflow.

## Proposal

### 1. Bootstrap npm once

1. Confirm the npm package name `ai-pantry` is available or owned by the intended npm account/organization.
2. Publish the first release manually from a clean checkout after running the package checks. Use the existing `1.0.0` package version for this bootstrap release.
3. In npm package settings, configure a trusted publisher for this GitHub repository and the dedicated workflow file, `.github/workflows/publish.yml`.
4. Confirm the trusted publisher points to `robertmassaioli/ai-pantry` and the exact workflow filename. Keep `package.json`'s repository URL aligned with that repository.

This one-time manual publication creates the npm package entry to which the trusted publisher is attached. After setup, routine releases should publish from GitHub Actions.

### 2. Add an explicit release workflow

Create `.github/workflows/publish.yml` with a `workflow_dispatch` trigger restricted to the `main` branch. A release should start only when someone deliberately runs this workflow; pull request checks and ordinary CI runs must never publish.

The workflow should:

1. Check out the selected `main` commit and use a GitHub-hosted runner.
2. Set up Node.js 24 and ensure npm is at least 11.5.1. npm trusted publishing currently requires Node 22.14.0 or newer and npm 11.5.1 or newer.
3. Set minimal permissions: `contents: read` for the build and `id-token: write` for npm's OIDC exchange. If the workflow also creates and pushes a Git tag or GitHub Release, grant `contents: write` only to the release job.
4. Compute the version from the current `package.json` major and `github.run_number`: `<major>.<run_number>.0`. The checked-in major remains the point where a maintainer deliberately chooses a breaking-version line. For example, with major `1`, workflow run 17 produces `1.17.0`.
5. Set that version in the package manifest and lockfile before installing, building, and packing, so the published package and the CLI's `--version` output agree.
6. Install with `npm ci` and run `npm run test:package`, which builds, runs the test suite, and checks the packed package using the computed release version.
7. Publish with `npm publish` using trusted publishing. Do not store an npm write token in GitHub secrets. npm automatically creates provenance attestations for eligible public packages published through trusted publishing.
8. Record the release as `v<major>.<run_number>.0` and create a GitHub Release with generated notes. The release tag must refer to the exact source used to build the published package.

Use a concurrency group to prevent overlapping release runs. The workflow should check whether the computed npm version already exists before publishing. If publication succeeded but a later release-recording step failed, a retry should skip the already-published version and finish the tag/release steps where possible. npm does not allow the same package name and version to be published again.

### 3. Version-number behavior

The dedicated publish workflow's `github.run_number` is the release sequence. CI runs in the existing `ci.yml` workflow do not affect it. Keep the publishing workflow as a dedicated workflow so unrelated test runs do not consume release numbers.

A newly dispatched release run consumes its run number even if validation or publication fails. This can leave gaps in the minor versions; the next run still advances and no previously used version is reused. Rerunning the same GitHub Actions run keeps its original run number, so the workflow must be idempotent for that version. Do not use `github.run_attempt` in the version because that would change the version on a retry of the same release.

The major component comes from the checked-in package version. A maintainer changes the major when intentionally starting a new major series. The GitHub run number continues increasing across major series, so the resulting version remains monotonic; for example, after `1.17.0`, a major bump to `2` followed by run 18 produces `2.18.0`.

### 4. Source and release records

The workflow should update `package.json` and `package-lock.json` to the computed release version and commit those manifest changes together with the `v<version>` tag. This keeps the repository's package metadata consistent with the npm package and makes the tagged source reproducible.

The release workflow therefore needs permission to write repository contents. If repository branch protection prevents the workflow from updating `main`, the implementation should stop and report that constraint rather than bypassing protection. A follow-up design can use a version-bump pull request or an approved release branch while retaining the same run-number version rule.

## Alternatives considered

| Approach | Benefits | Costs | Decision |
| --- | --- | --- | --- |
| Publish every push to `main` | No manual release action | Every code change becomes an npm release; failed runs consume sequence numbers | Do not use initially |
| Publish on a manually created version tag | Familiar and easy to audit | The tag needs a version before the workflow runs, so it does not naturally make the action run number the minor version | Do not use for the requested version scheme |
| Dispatch a dedicated publish workflow and use its run number | Explicit release intent; CI runs do not consume release numbers; automatic version calculation | Failed new runs can leave gaps; workflow must update manifests and handle retries | Recommended |
| Store an npm automation token in GitHub secrets | Works with older publishing setups | Long-lived credential must be protected and rotated | Prefer OIDC trusted publishing |

## Security and operational considerations

- Configure npm trusted publishing for the exact repository and workflow filename. The npm configuration is an external prerequisite and should be verified before relying on the workflow.
- Use a GitHub-hosted runner. npm's current trusted-publishing support does not include self-hosted runners.
- Keep permissions job-scoped. Only the publish job needs `id-token: write`; only the release-recording step needs repository write access.
- Do not run the publish job for pull requests, forks, or arbitrary branches.
- Keep the release workflow filename stable: npm's trust configuration names that workflow.
- Check the npm registry for the version before publishing. Package name/version pairs are immutable once published.
- Treat skipped run numbers as expected if a new release run fails before publishing.
- Preserve the current CI workflow as the required validation path; the release workflow must pass the same tests before publishing.

## Open questions

1. **Should releases be started by clicking `workflow_dispatch`, or should a future GitHub Release event start the publish workflow?** Options: manual dispatch on `main`; create a release first and publish from that event; or publish on each push to `main`. **Recommendation:** use `workflow_dispatch` on `main` initially because the version is derived from the publishing workflow run number and a deliberate release start avoids publishing every commit.
2. **Can the workflow commit package version changes directly to `main`?** Options: allow the release workflow to push its version commit and tag; have it open a pull request for the version update; or keep version changes out of the branch. **Recommendation:** allow a narrowly scoped release job to commit the computed manifest version and tag when repository policy permits. If branch protection blocks that, use a pull request flow rather than weakening protection. Keeping manifests synchronized with the published tarball is important for reproducibility.
3. **Should the minor sequence ever reset for a major version?** Options: continue using the same workflow run number across major versions, or introduce a separate release counter. **Recommendation:** continue using `github.run_number` as requested, so the minor value remains increasing even after a major bump.

## Validation and exit criteria

- The initial `1.0.0` package exists on npm and the trusted publisher is configured for this repository and workflow.
- A dry run or non-publishing workflow test verifies version calculation, manifest and lockfile updates, packed package contents, and tag naming.
- Tests and package smoke checks complete before the publish step can run.
- A successful release publishes `<major>.<github.run_number>.0`, creates a matching `v<version>` tag and GitHub Release, and leaves the checked-in manifest at the same version.
- Pull requests and ordinary CI runs cannot publish.
- A rerun does not attempt to publish an already-existing npm version a second time.
- Workflow permissions and npm publisher settings are documented in the release setup instructions.

## References

- [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
- [npm package publishing](https://docs.npmjs.com/cli/v12/commands/npm-publish/)
- [npm provenance statements](https://docs.npmjs.com/generating-provenance-statements/)
- [GitHub Actions contexts, including `github.run_number`](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts)
- [GitHub Actions OpenID Connect](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/about-security-hardening-with-openid-connect)
