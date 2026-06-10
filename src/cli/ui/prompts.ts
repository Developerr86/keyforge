// Interactive prompt definitions. All Inquirer usage lives here.

import { select, input, confirm } from '@inquirer/prompts';
import path from 'node:path';
import type { OpenTarget, PythonEnvStrategy } from '../../shared/types.js';

/**
 * Ask where to clone. Offers "here" (cwd/repoName) or a custom directory.
 * Returns an absolute destination path.
 */
export async function promptDestination(repoName: string): Promise<string> {
  const defaultDest = path.resolve(process.cwd(), repoName);

  const where = await select({
    message: `Where should KeyForge clone ${repoName}?`,
    choices: [
      { name: `Here  ${defaultDest}`, value: 'here' },
      { name: 'A different directory…', value: 'other' },
    ],
  });

  if (where === 'here') return defaultDest;

  const custom = await input({
    message: 'Destination path:',
    default: defaultDest,
  });
  return path.resolve(custom.trim() || defaultDest);
}

/** Ask whether to overwrite / reuse a non-empty destination. */
export async function promptOverwrite(dest: string): Promise<boolean> {
  return confirm({
    message: `"${dest}" already exists and isn't empty. Pick a different folder instead?`,
    default: true,
  });
}

/**
 * Ask how to install a Python project's dependencies. Defaults to a local
 * .venv (safest); also offers global, conda, and uv.
 */
export async function promptPythonEnv(stackLabel: string): Promise<PythonEnvStrategy> {
  return select<PythonEnvStrategy>({
    message: `How should KeyForge install ${stackLabel} dependencies?`,
    choices: [
      { name: 'Local virtual env (.venv) — recommended', value: 'venv' },
      { name: 'Globally (system Python)', value: 'global' },
      { name: 'Conda environment', value: 'conda' },
      { name: 'uv environment', value: 'uv' },
    ],
    default: 'venv',
  });
}

/**
 * After a required tool is found unavailable, ask whether to pick a different
 * environment. Returns true to re-select, false to continue anyway.
 */
export async function promptReselectEnv(tool: string): Promise<boolean> {
  return confirm({
    message: `Choose a different environment instead of ${tool}? (No = try ${tool} anyway)`,
    default: true,
  });
}

/** Ask for a conda environment name. */
export async function promptCondaEnvName(defaultName: string): Promise<string> {
  const name = await input({
    message: 'Conda environment name:',
    default: defaultName,
  });
  return name.trim() || defaultName;
}

/** Ask how to open the project once setup finishes. */
export async function promptOpenTarget(): Promise<OpenTarget> {
  return select<OpenTarget>({
    message: 'Open the project when setup is done?',
    choices: [
      { name: 'VS Code', value: 'vscode' },
      { name: 'New terminal here', value: 'terminal' },
      { name: 'No, just finish', value: 'none' },
    ],
    default: 'vscode',
  });
}
