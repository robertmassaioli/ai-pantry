# 001: Detect project types and integrate ai-pantry

**Status:** In progress

**Scope:** This proposal is for the `ai-pantry` repository. It is a project-specific plan for future `init` integration behavior; it is not part of the generic structure generated in other repositories.

## Context

Running `ai-pantry init` currently creates the AI planning files, but users still need to discover how to run `ai-pantry check` and keep numbering valid. Repositories use different manifests, package managers, task runners, hook managers, and CI providers. A safe integration should fit the repository instead of copying a single setup into every project.

## Goals

- Detect the repository root, project types, package managers, task runners, hook managers, and CI configuration from files that already exist.
- Make `ai-pantry check` easy to run through the project’s normal commands.
- Offer commit-time and CI enforcement where the repository already has a suitable mechanism.
- Handle monorepos and mixed-language repositories without installing the tool repeatedly.
- Preserve existing configuration and make every proposed change reviewable and repeatable.

## Non-goals

- Replacing a project’s package manager, hook manager, task runner, or CI provider.
- Silently changing Git’s local `core.hooksPath` configuration or overwriting user-authored hook files.
- Installing dependencies or modifying manifests during plain `init` without an explicit integration choice.
- Claiming that a local Git hook guarantees enforcement. Git hooks can be bypassed and are not automatically shared with every clone.

## Detection proposal

1. Find the Git working-tree root when one exists; otherwise use the requested directory. Never assume the current directory is the repository root.
2. Inspect a bounded set of root-level markers and workspace files. Report all detected types rather than choosing the first match. For example, a repository can contain a Node toolchain and a Rust workspace at once.
3. Detect monorepos from workspace declarations and common root manifests. Prefer one root-level installation and one root-level check when the AI directory is shared. Do not walk every nested dependency or generated directory.
4. Print the proposed changes before applying them. Support `--dry-run`; make repeated integration idempotent; preserve unknown configuration and existing user edits.
5. Separate scaffolding from integration. Plain `init` should create the AI files and this proposal. A future `integrate` command or explicit `init --integrate` option should perform selected changes after showing a plan.

## Project-type integration matrix

| Detected project | Suggested entry point | Dependency and enforcement guidance |
| --- | --- | --- |
| Git repository (cross-cutting) | A detected pre-commit manager; otherwise offer a version-controlled hook setup | Add `ai-pantry check` to an existing hook without replacing other commands. Do not write directly into `.git/hooks` as the only setup: those files are local and do not travel with clones. Git’s `core.hooksPath` changes hook lookup and must not be changed silently. A hook can improve feedback, but CI is the shared enforcement point. |
| Node.js / TypeScript / JavaScript | A package script such as `ai:check` or `ai-pantry:check` | Add `ai-pantry` as a dev dependency using the detected npm, pnpm, Yarn, or Bun lockfile and package manager. Do not copy the CLI implementation into `scripts/`; add only a thin wrapper if a package script cannot invoke it directly. In workspaces, prefer the root package. |
| Python | Existing `pre-commit` configuration or a Make/Just/Task command | Keep Python dependencies separate from this Node.js CLI. A pre-commit hook using `language: system` can invoke a locally installed CLI, but it requires Node and the CLI to be available. Avoid `npx` network downloads on every commit. |
| Rust | A Make/Just/Task command; optionally a Cargo alias when the team already uses Cargo aliases | Do not add a Node dependency to `Cargo.toml`. Document the Node runtime and CLI installation or invoke a repository-local executable. |
| Go | Existing Makefile or Taskfile target | Keep the command at the module or workspace root. Do not add a Go module dependency for a Node CLI. |
| Java / Kotlin | Existing Gradle or Maven task | Add a named verification task that invokes the local CLI only when Node is part of the toolchain. Avoid making every compile depend on an implicit network install. |
| .NET | An opt-in MSBuild target or existing Make/Task command | `Directory.Build.targets` can add shared targets across projects, but it affects a broad directory tree; offer this only after review and when Node is available. Keep the target named and explicitly runnable. |
| Ruby | Existing Rake task or Make/Task command | Do not add the Node CLI to the Gemfile. Provide a task that invokes a locally installed CLI and clearly states the runtime requirement. |
| PHP | Existing Composer script or Make/Task command | Add a Composer script only when the repository already has a usable Node installation strategy. Avoid mixing the CLI into PHP dependencies. |
| C / C++ | Existing Make, CMake, or task-runner target | Add an explicit `ai-check` target; do not make normal compilation depend on Node unless the project already requires it. |
| Other or mixed repositories | Existing Makefile, Justfile, Taskfile, or documented CLI command | Prefer a small explicit command over introducing a new task runner or language-specific dependency manager. |

## Hooks and CI

- Detect hook-manager configuration before offering changes. Examples include `.pre-commit-config.yaml`, `.husky/`, Lefthook, and simple-git-hooks. Add a hook entry through that manager’s documented configuration and never replace an existing hook.
- If there is no hook manager, recommend a tracked, versioned setup with an explicit install step. Do not rely on writing to `.git/hooks` because it is local-only, or on setting `core.hooksPath` without the user’s consent.
- Detect existing CI configuration and offer a `ai-pantry check` step in the current workflow. Do not create a second CI system.
- For repositories that need merge enforcement, make the CI job a required status check in the hosting provider’s branch protection or ruleset configuration. A local hook alone cannot enforce this for the team.
- If Node is unavailable in CI, fail with a clear runtime/install instruction; do not download an unpinned CLI at check time.

## Recommendation

Keep `init` non-invasive: generate the planning structure and this proposal, then show detected project markers and a suggested integration command. Implement a separate, idempotent integration workflow with `--dry-run` and explicit selection of package scripts, hooks, and CI changes. For Node projects, install the CLI as a dev dependency and add a package script. For other ecosystems, prefer the existing task runner and only use the CLI when Node is already an accepted toolchain dependency. For Git hooks, integrate with an existing manager or offer a tracked hook setup; use CI required checks for team-wide enforcement.

## Implementation status

The first `integrate` command supports root-level project detection, Node.js package integration through the selected package manager, and opt-in hook integration with an existing pre-commit or Husky setup. `--dry-run` previews changes. Other language task runners and CI workflows are detected but left unchanged until their formats can be edited safely without replacing user configuration.

## Open questions

1. **Should integrations happen automatically during `init`?** Options: always modify detected files; prompt for each integration; or keep `init` scaffold-only and provide `integrate`. **Recommendation:** keep `init` scaffold-only and use an explicit integration command, because package scripts, hooks, and CI are user-owned behavior.
2. **Should Git repositories always receive a pre-commit hook?** Options: write a local hook; add a tracked hook framework; or only integrate with a manager already present. **Recommendation:** integrate an existing manager automatically only after explicit selection, and offer a tracked setup when none exists. Local hook installation should remain opt-in; CI should provide shared enforcement.
3. **How should non-Node projects obtain the CLI?** Options: require a local Node install; download through `npx`; vendor compiled files; or provide a standalone executable. **Recommendation:** start with an already-installed, pinned local CLI and clear runtime diagnostics. Investigate a standalone distribution before promising seamless support to projects that do not use Node.
4. **How much should monorepo detection cover?** Options: root manifests only; common workspace formats; or arbitrary recursive discovery. **Recommendation:** support a small documented set of workspace markers at the root first, and report ambiguity rather than guessing.

## Validation and exit criteria

- Fixtures cover clean Git, existing hooks, no hook manager, each supported language marker, mixed-language repositories, and common monorepo layouts.
- Dry-run output names every file and package command that would change.
- Integration can be run repeatedly without duplicate scripts or hook entries. Existing user-owned content remains byte-for-byte intact outside targeted edits.
- Tests verify that numbering checks run from the repository root and return a failing exit status for invalid numbering.
- Documentation distinguishes local convenience from CI enforcement and lists required runtimes.

## References

- [Git hooks](https://git-scm.com/docs/githooks) and [Git `core.hooksPath`](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corehooksPath)
- [npm dependencies and devDependencies](https://docs.npmjs.com/specifying-dependencies-and-devdependencies-in-a-package-json-file/)
- [pre-commit configuration](https://pre-commit.com/#pre-commit-configyaml)
- [Cargo aliases](https://doc.rust-lang.org/cargo/reference/config.html#alias)
- [MSBuild directory customization](https://learn.microsoft.com/en-us/visualstudio/msbuild/customize-by-directory) and [Exec task](https://learn.microsoft.com/en-us/visualstudio/msbuild/exec-task)
- [GitHub required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)
