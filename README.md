# ai-pantry

A small TypeScript Node.js CLI for adding a useful AI planning structure to an existing repository. It uses the planning patterns found across many of Robert's projects and creates the structure under `ai/` by default. Choose another directory name when needed.

## Use

To run from a source checkout:

```sh
npm ci
npm run build
node dist/cli.js init
```

To run the published package from npm:

```sh
npx ai-pantry init
```

This creates `ai/` with a project brief and starter indexes for proposals, notes, and specifications. Existing files are preserved, so it is safe to run again.

```sh
npx ai-pantry init ai
npx ai-pantry init --directory ai-proposals
npx ai-pantry init --dry-run
npx ai-pantry check
npx ai-pantry check --fix
npx ai-pantry next proposal
npx ai-pantry next note --directory ai-planning
npx ai-pantry integrate --dry-run
npx ai-pantry integrate
npx ai-pantry integrate --hooks
```

`check` validates Markdown and HTML documents directly inside `proposals/`, `notes/`, and `specs/`. All three folders must exist. Numbering is independent in each folder and must start at numeric value 1, increase without duplicates or gaps, and use at least three digits. Prefixes must have the same width within each category. Filenames follow `NNN-slug.md` or `NNN-slug.html`, with a lowercase kebab-case slug, such as `001-first-proposal.md`. When numbering reaches `1000`, run `check --fix` to add a leading zero to earlier filenames in that category and update matching Markdown and HTML filename references under `ai/`; the category then uses four-digit prefixes. `README.md`, `README.html`, and files outside the Markdown and HTML contract are ignored. The command exits with status 1 when it finds any issue.

`next` accepts `proposal`, `note`, or `spec` and prints the next number using that category’s current prefix width, only when the existing sequence is valid. If the sequence has a gap, duplicate, unnumbered Markdown or HTML file, invalid slug, or mixed prefix widths, it reports the issue and exits with status 1 instead of suggesting a number.

The CLI does not install or generate an AI agent skill. The generated Markdown is intended to be edited for each repository.

`integrate` detects project markers from the Git repository root. In a Node.js project, it uses the detected package manager to add `ai-pantry` as a dev dependency and adds the `ai:check` package script. `--dry-run` previews the package changes. Pass `--hooks` to add the check to an existing `.pre-commit-config.yaml` or Husky hook without replacing other commands. It does not change Git's local hook configuration or existing CI workflows. Other project types are detected and reported, but their task-runner and CI files are not edited automatically yet.

The package is licensed under MIT. `npm pack` builds `dist/` automatically before creating the package tarball.

## Releases

Every successful CI run for a push to `main` triggers `.github/workflows/publish.yml`. The publish workflow uses npm trusted publishing and sets the release version to `<package-major>.<publish-workflow-run-number>.0`, then commits that version to `main`, publishes it to npm, and creates a matching Git tag and GitHub Release. Pull requests and failed CI runs do not publish. Failed main builds may consume publish workflow run numbers, so minor versions can have gaps. The `main` GitHub Actions environment and the npm trusted publisher must stay configured for the `publish.yml` workflow.

## Development

Requires Node.js 20 or newer.

```sh
npm install
npm test
npm run build
node dist/cli.js --help
npm run test:package
```

`test:package` runs the test suite, packs the package, installs the tarball in a temporary directory, and smoke-tests its installed CLI.
