// Detects whether a required CLI tool (uv, conda, python) is usable.
// Distinguishes three states so the CLI can give a precise message:
//   available    — runnable on PATH
//   not-on-path  — found in a known install location but not on PATH
//   missing      — not found anywhere we looked
// Pure Core Engine: no CLI deps.

import { existsSync, readdirSync, statSync } from 'node:fs';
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
  // PATH commands + hints; candidate probing is handled by probePython (below),
  // which expands platform-specific install locations (incl. Windows globs).
  return {
    id: 'python',
    commands: platform === 'win32' ? ['python', 'py'] : ['python3', 'python'],
    candidates: [],
    installHint: 'Install Python 3 from https://www.python.org/downloads/ and ensure it is on your PATH.',
    pathHint: 'Add Python to your PATH and restart the terminal, then try again.',
  };
}

/** winget install guidance shown when only the Microsoft Store stub is found. */
const STORE_STUB_HINT =
  "Python isn't installed (the Microsoft Store stub doesn't count). " +
  'Install from python.org or via winget: winget install Python.Python.3';

/** Find `Python3*` subdirectories under `parent` and return their python.exe. */
function globPython3Dirs(parent: string): string[] {
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^python3/i.test(d.name))
      .map((d) => path.join(parent, d.name, 'python.exe'));
  } catch {
    return [];
  }
}

/**
 * Probe locations for a Python install, split into genuine install paths and the
 * unreliable Microsoft Store redirect stub (Windows only). Platform-aware.
 */
function pythonCandidatePaths(platform: NodeJS.Platform): {
  real: string[];
  storeStub: string | null;
} {
  const h = home();
  if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
    const sysDrive = (process.env.SystemDrive || 'C:') + path.sep;
    const real = [
      ...globPython3Dirs(path.join(local, 'Programs', 'Python')),
      ...globPython3Dirs(sysDrive), // legacy C:\Python3*\python.exe
    ];
    const storeStub = path.join(local, 'Microsoft', 'WindowsApps', 'python.exe');
    return { real, storeStub };
  }
  if (platform === 'darwin') {
    return {
      real: [
        '/usr/bin/python3',
        '/usr/local/bin/python3',
        '/opt/homebrew/bin/python3',
        path.join(h, '.pyenv', 'shims', 'python'),
        path.join(h, '.asdf', 'shims', 'python'),
      ],
      storeStub: null,
    };
  }
  // linux + others
  return {
    real: [
      '/usr/bin/python3',
      '/usr/local/bin/python3',
      path.join(h, '.pyenv', 'shims', 'python'),
      path.join(h, '.asdf', 'shims', 'python'),
      path.join(h, '.local', 'bin', 'python3'),
    ],
    storeStub: null,
  };
}

/**
 * Detect the Microsoft Store `python.exe` redirect stub: a 0-byte (or App
 * Execution Alias) file that opens the Store instead of running Python. Checks
 * the file size first, then tries `--version` with a short timeout.
 */
export async function isWindowsStorePythonStub(p: string): Promise<boolean> {
  try {
    if (statSync(p).size === 0) return true;
  } catch {
    return false; // unreadable / absent — caller has already checked existence
  }
  try {
    await execa(p, ['--version'], { timeout: 2000 });
    return false; // ran and reported a version — a real interpreter
  } catch {
    return true; // launched the Store, hung (timeout), or otherwise failed
  }
}

/** Probe Python install locations after PATH lookup misses. */
async function probePython(platform: NodeJS.Platform, spec: ToolSpec): Promise<ToolCheck> {
  const { real, storeStub } = pythonCandidatePaths(platform);

  for (const candidate of real) {
    if (existsSync(candidate)) {
      return { tool: 'python', status: 'not-on-path', foundAt: candidate, hint: spec.pathHint };
    }
  }

  // Only the Store location remained — distinguish a real interpreter from the stub.
  if (storeStub && existsSync(storeStub)) {
    if (await isWindowsStorePythonStub(storeStub)) {
      return { tool: 'python', status: 'missing', hint: STORE_STUB_HINT };
    }
    return { tool: 'python', status: 'not-on-path', foundAt: storeStub, hint: spec.pathHint };
  }

  return { tool: 'python', status: 'missing', hint: spec.installHint };
}

const SPECS: Record<'uv' | 'conda' | 'python', (p: NodeJS.Platform) => ToolSpec> = {
  uv: uvSpec,
  conda: condaSpec,
  python: pythonSpec,
};

async function canRun(command: string): Promise<boolean> {
  // Test seam: KEYFORGE_FAKE_MISSING_TOOLS lets tests fake a tool off PATH
  // without touching the real environment (mirrors $KEYFORGE_CONFIG_DIR).
  const faked = (process.env.KEYFORGE_FAKE_MISSING_TOOLS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  if (faked.includes(command)) return false;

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

  // Python probes globbed install locations and the Store stub separately.
  if (tool === 'python') {
    return probePython(platform, spec);
  }

  for (const candidate of spec.candidates) {
    if (existsSync(candidate)) {
      return { tool: spec.id, status: 'not-on-path', foundAt: candidate, hint: spec.pathHint };
    }
  }

  return { tool: spec.id, status: 'missing', hint: spec.installHint };
}
