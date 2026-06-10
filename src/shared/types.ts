// Shared types used across the Core Engine and CLI.
// Core Engine must never import from the CLI — these types are the contract.

/** A single detected technology stack within a cloned repo. */
export interface DetectedStack {
  /** Stable machine id, e.g. 'node', 'python-pip', 'rust'. */
  type: string;
  /** Human-readable label shown to the user, e.g. 'Node.js (pnpm)'. */
  label: string;
  /** The marker file that triggered detection, e.g. 'package.json'. */
  marker: string;
  /**
   * Shell command lines to run, in order, to install dependencies.
   * Empty when {@link autoRun} is false (the stack is detected but not run).
   */
  installCommands: string[];
  /**
   * Whether KeyForge will run the install commands automatically.
   * False for stacks that are risky/ambiguous to auto-run (Docker, Make).
   */
  autoRun: boolean;
  /** Optional note shown to the user (e.g. why it wasn't auto-run). */
  note?: string;
  /** True for Node + npm stacks: run `npm audit fix` after a clean install. */
  npmAudit?: boolean;
  /**
   * Present for pip-installable Python stacks. Lets the CLI prompt for an
   * environment strategy (global / venv / conda / uv) and rebuild the install
   * commands accordingly. `target` is the pip argument, e.g.
   * '-r requirements.txt' or '.'.
   */
  python?: { target: string };
}

/** An API key / secret the project appears to require. */
export interface RequiredKey {
  /** The environment variable name, e.g. 'OPENAI_API_KEY'. */
  name: string;
  /** Where KeyForge found it. */
  source: 'env-example' | 'readme';
  /** Detected provider id (e.g. 'openai') or null if unknown. */
  provider: string | null;
  /** The file the key was found in, relative to the repo root. */
  file: string;
}

/** Result of scanning a repo for required credentials. */
export interface KeyDetectionResult {
  keys: RequiredKey[];
  /** Env example files that were parsed, relative to repo root. */
  envExampleFiles: string[];
  /** README/doc files that were scanned, relative to repo root. */
  scannedDocs: string[];
}

/** Outcome of running a single stack's install commands. */
export interface InstallOutcome {
  stack: DetectedStack;
  success: boolean;
  /** Human-readable failure reason when success is false. */
  error?: string;
  /** Set for npm stacks after the audit step ran. */
  audit?: {
    /** Total vulnerabilities found before fixing. */
    vulnerabilities: number;
    /** Whether `npm audit fix` was run. */
    fixAttempted: boolean;
  };
}

export type PythonEnvStrategy = 'global' | 'venv' | 'conda' | 'uv';

export type OpenTarget = 'vscode' | 'terminal' | 'none';
