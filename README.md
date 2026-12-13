# ai-pantry

A small TypeScript Node.js CLI for adding a useful AI planning structure to an existing repository. It uses the planning patterns found across many of Robert's projects and creates the structure under `ai/` by default. Choose another directory name when needed.

## Use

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
npx ai-pantry next proposal
npx ai-pantry next note --directory ai-planning
```

`check` validates Markdown documents directly inside `proposals/`, `notes/`, and `specs/`. All three folders must exist. Numbering is independent in each folder and must start at `001`, increase without duplicates or gaps, and use at least three digits (for example, `001-first-proposal.md`). `README.md` indexes and non-Markdown files are ignored. The command exits with status 1 when it finds any issue.

`next` accepts `proposal`, `note`, or `spec` and prints the next number, padded to at least three digits, only when the existing sequence is valid. If the sequence has a gap, duplicate, unnumbered Markdown file, or incorrectly padded number, it reports the issue and exits with status 1 instead of suggesting a number.

The CLI does not install or generate an AI agent skill. The generated Markdown is intended to be edited for each repository.

## Development

Requires Node.js 20 or newer.

```sh
npm install
npm test
npm run build
node dist/cli.js --help
```
