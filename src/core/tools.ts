// Detects whether a required CLI tool (uv, conda, python) is usable.
// Distinguishes three states so the CLI can give a precise message:
//   available    — runnable on PATH
//   not-on-path  — found in a known install location but not on PATH
//   missing      — not found anywhere we looked
// Pure Core Engine: no CLI deps.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';

export type ToolStatus = 'available' | 'not-on-path' | 'missing';

export interface ToolCheck {
  /** Display name, e.g. 'uv', 'conda', 'python'. */
  tool: string;
  status: ToolStatus;
  /** Absolute path where it was found when status is 'not-on-path'. */
  foundAt?: string;
  /** Guidance shown to the user. */
  hint: string;
}

interface ToolSpec {
  id: string;
  /** Command names to try on PATH (first that runs wins). */
  commands: string[];
  /** Absolute paths to probe when not on PATH. */
  candidates: string[];
  installHint: string;
  pathHint: string;
}

function home(): string {
  return process.env.USERPROFILE || process.env.HOME || '';
}

function uvSpec(platform: NodeJS.Platform): ToolSpec {
  const h = home();
  const local = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
  const candidates =
    platform === 'win32'
      ? [
          path.join(h, '.local', 'bin', 'uv.exe'),
          path.join(h, '.cargo', 'bin', 'uv.exe'),
          path.join(local, 'uv', 'uv.exe'),
          path.join(local, 'Programs', 'uv', 'uv.exe'),
        ]
      : [
          path.join(h, '.local', 'bin', 'uv'),
          path.join(h, '.cargo', 'bin', 'uv'),
          '/usr/local/bin/uv',
          '/opt/homebrew/bin/uv',
        ];
  return {
    id: 'uv',
    commands: ['uv'],
    candidates,
    installHint: 'Install it from https://docs.astral.sh/uv/ (e.g. `pip install uv`, or the official installer).',
    pathHint: 'Add its folder to your PATH and restart the terminal, then try again.',
  };
}

function condaSpec(platform: NodeJS.Platform): ToolSpec {
  const h = home();
  const local = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  const distros = ['anaconda3', 'miniconda3', 'miniforge3'];

  let candidates: string[] = [];
  if (platform === 'win32') {
    const roots = [
      ...distros.map((d) => path.join(h, d)),
      ...distros.map((d) => path.join(local, d)),
      ...distros.map((d) => path.join(programData, d)),
    ];
    candidates = roots.flatMap((r) => [
      path.join(r, 'Scripts', 'conda.exe'),
      path.join(r, 'condabin', 'conda.bat'),
    ]);
  } else {
    const roots = [
      ...distros.map((d) => path.join(h, d)),
      ...distros.map((d) => path.join('/opt', d)),
      '/opt/conda',
    ];
    candidates = roots.map((r) => path.join(r, 'bin', 'conda'));
  }
  return {
    id: 'conda',
    commands: ['conda'],
    candidates,
    installHint: 'Install Miniconda or Anaconda from https://docs.conda.io/.',
    pathHint: 'Run `conda init` (or add it to PATH) and restart the terminal, then try again.',
  };
}

function pythonSpec(platform: NodeJS.Platform): ToolSpec {
  // Python install locations are too varied to probe reliably, so we only
  // report available vs. missing for it (no 'not-on-path' detection).
  return {
    id: 'python',
    commands: platform === 'win32' ? ['python', 'py'] : ['python3', 'python'],
    candidates: [],
    installHint: 'Install Python 3 from https://www.python.org/downloads/ and ensure it is on your PATH.',
    pathHint: 'Add Python to your PATH and restart the terminal, then try again.',
  };
}

const SPECS: Record<'uv' | 'conda' | 'python', (p: NodeJS.Platform) => ToolSpec> = {
  uv: uvSpec,
  conda: condaSpec,
  python: pythonSpec,
};

async function canRun(command: string): Promise<boolean> {
  try {
    // No shell: lets cross-spawn resolve .exe/.cmd and surface ENOENT cleanly.
    await execa(command, ['--version'], { timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

/** Check a tool's availability. `tool` must be one of: uv, conda, python. */
export async function checkTool(
  tool: 'uv' | 'conda' | 'python',
  platform: NodeJS.Platform = process.platform,
): Promise<ToolCheck> {
  const spec = SPECS[tool](platform);

  for (const cmd of spec.commands) {
    if (await canRun(cmd)) {
      return { tool: spec.id, status: 'available', hint: '' };
    }
  }

  for (const candidate of spec.candidates) {
    if (existsSync(candidate)) {
      return { tool: spec.id, status: 'not-on-path', foundAt: candidate, hint: spec.pathHint };
    }
  }

  return { tool: spec.id, status: 'missing', hint: spec.installHint };
}
