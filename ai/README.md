# ai

This directory holds AI-facing project context and planning documents. Keep durable decisions and current guidance here; link to source files rather than copying large amounts of code.

## Contents

- [Project brief](./project-brief.md) — purpose, goals, constraints, and current status.
- [Proposals](./proposals/README.md) — scoped changes and design proposals, including [project type detection and tool integration](./proposals/001-project-type-detection-and-tool-integration.md) and [publishing npm releases from GitHub Actions](./proposals/002-publish-npm-from-github-actions.md).
- [Notes](./notes/README.md) — investigations and working notes.
- [Specs](./specs/README.md) — durable technical or product specifications.

Numbered documents use a consistent numeric width within each category, starting at three digits, followed by a dash and a lowercase kebab-case slug. When a number gains another digit, run `ai-pantry check --fix` to pad existing filenames and update links.

Update this index when adding a new kind of document.
