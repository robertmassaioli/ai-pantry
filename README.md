# ai-pantry

A small TypeScript Node.js CLI for adding a useful AI planning structure to an existing repository. It uses the planning patterns found across many of Robert's projects and creates the structure under `ai/` by default. Choose another directory name when needed.

## Use

From a checkout before the package is published:

```sh
npm ci
npm run build
node dist/cli.js init
```

After publishing the package, use it with:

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
```

`check` validates Markdown documents directly inside `proposals/`, `notes/`, and `specs/`. All three folders must exist. Numbering is independent in each folder and must start at numeric value 1, increase without duplicates or gaps, and use at least three digits. Prefixes must have the same width within each category. Filenames follow `NNN-slug.md`, with a lowercase kebab-case slug, such as `001-first-proposal.md`. When numbering reaches `1000`, run `check --fix` to add a leading zero to earlier filenames in that category and update matching Markdown filename references under `ai/`; the category then uses four-digit prefixes. `README.md` indexes and non-Markdown files are ignored. The command exits with status 1 when it finds any issue.

`next` accepts `proposal`, `note`, or `spec` and prints the next number using that category’s current prefix width, only when the existing sequence is valid. If the sequence has a gap, duplicate, unnumbered Markdown file, invalid slug, or mixed prefix widths, it reports the issue and exits with status 1 instead of suggesting a number.

The CLI does not install or generate an AI agent skill. The generated Markdown is intended to be edited for each repository.

The package is licensed under MIT. `npm pack` builds `dist/` automatically before creating the package tarball.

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
