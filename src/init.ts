import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type InitOptions = {
  dryRun?: boolean;
};

export type InitResult = {
  created: string[];
  skipped: string[];
};

type Template = {
  path: string;
  contents: string;
};

const templatesFor = (directoryName: string): Template[] => [
  {
    path: 'README.md',
    contents: `# ${directoryName}\n\nThis directory holds AI-facing project context and planning documents. Keep durable decisions and current guidance here; link to source files rather than copying large amounts of code.\n\n## Contents\n\n- [Project brief](./project-brief.md) — purpose, goals, constraints, and current status.\n- [Proposals](./proposals/README.md) — scoped changes and design proposals.\n- [Notes](./notes/README.md) — investigations and working notes.\n- [Specs](./specs/README.md) — durable technical or product specifications.\n\nNumbered documents use a consistent numeric width within each category, starting at three digits, followed by a dash and a lowercase kebab-case slug. When a number gains another digit, run the ai-pantry check --fix command to pad existing filenames and update links.\n\nUpdate this index when adding a new kind of document.\n`,
  },
  {
    path: 'project-brief.md',
    contents: `# Project brief\n\n## Purpose\n\n<!-- What does this project do, and who is it for? -->\n\n## Goals\n\n- \n\n## Non-goals\n\n- \n\n## Constraints\n\n- \n\n## Current status\n\n<!-- What works today? Link to relevant code or evidence. -->\n`,
  },
  {
    path: 'proposals/README.md',
    contents: `# Proposals\n\nStore focused proposals for changes that need a design or decision before implementation. Include context, goals, non-goals, options, a recommendation, risks, and validation steps. Link related proposals and source code.\n`,
  },
  {
    path: 'notes/README.md',
    contents: `# Notes\n\nStore investigations, experiments, and useful findings here. Record the question, evidence, environment, and any limits so future readers can judge how current the finding is.\n`,
  },
  {
    path: 'specs/README.md',
    contents: `# Specifications\n\nStore durable descriptions of system behavior, interfaces, and domain rules here. Keep specifications aligned with the implementation and link to the code that enforces them.\n`,
  },
];

/** Create an AI planning structure, leaving any existing files untouched. */
export async function initStructure(
  targetDirectory: string,
  options: InitOptions = {},
): Promise<InitResult> {
  const root = path.resolve(targetDirectory);
  const directoryName = path.basename(root);
  const result: InitResult = { created: [], skipped: [] };

  for (const template of templatesFor(directoryName)) {
    const filePath = path.join(root, template.path);
    if (await exists(filePath)) {
      result.skipped.push(filePath);
      continue;
    }
    if (options.dryRun) {
      result.created.push(filePath);
      continue;
    }

    try {
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, template.contents, { flag: 'wx' });
      result.created.push(filePath);
    } catch (error) {
      if (isAlreadyExists(error)) {
        result.skipped.push(filePath);
        continue;
      }
      throw error;
    }
  }

  return result;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
}
