// Python environment strategies. Builds the install command list for a chosen
// environment (global / venv / conda / uv). Pure Core Engine, no CLI deps.

import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PythonEnvStrategy } from '../shared/types.js';

/** The CLI tool a strategy depends on (used for availability checks). */
export function requiredToolFor(strategy: PythonEnvStrategy): 'uv' | 'conda' | 'python' {
  switch (strategy) {
    case 'uv':
      return 'uv';
    case 'conda':
      return 'conda';
    case 'venv':
    case 'global':
      return 'python';
  }
}

export interface PythonInstallOptions {
  platform?: NodeJS.Platform;
  /** Repo directory, used to detect an existing venv. */
  dir?: string;
  /** Conda environment name (defaults to 'venv'). */
  condaEnvName?: string;
}

/**
 * Build the shell commands to install `target` (a pip argument such as
 * '-r requirements.txt' or '.') under the given environment strategy.
 */
export function buildPythonInstallCommands(
  strategy: PythonEnvStrategy,
  target: string,
  opts: PythonInstallOptions = {},
): string[] {
  const platform = opts.platform ?? process.platform;
  const isWin = platform === 'win32';
  const py = isWin ? 'python' : 'python3';

  switch (strategy) {
    case 'global':
      return [`${py} -m pip install ${target}`];

    case 'venv': {
      const dir = opts.dir ?? '.';
      const existingVenv = existsSync(path.join(dir, 'venv')) ? 'venv' : '.venv';
      const hasVenv = existsSync(path.join(dir, '.venv')) || existsSync(path.join(dir, 'venv'));
      const venvPy = isWin
        ? `${existingVenv}\\Scripts\\python.exe`
        : `${existingVenv}/bin/python`;
      const cmds: string[] = [];
      if (!hasVenv) cmds.push(`${py} -m venv .venv`);
      // Always invoke the venv's python directly — never rely on activation.
      cmds.push(`${venvPy} -m pip install ${target}`);
      return cmds;
    }

    case 'conda': {
      const name = opts.condaEnvName?.trim() || 'venv';
      return [
        `conda create -y -n ${name} python`,
        `conda run -n ${name} python -m pip install ${target}`,
      ];
    }

    case 'uv':
      return ['uv venv', `uv pip install ${target}`];
  }
}
