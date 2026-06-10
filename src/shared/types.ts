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

// ---------------------------------------------------------------------------
// Phase 2 — The Vault
// ---------------------------------------------------------------------------

/** The five top-level buckets every vault entry belongs to. */
export type VaultCategory = 'api-keys' | 'urls' | 'ids' | 'config' | 'paths';

/** Confidence in a classification's *type* guess. */
export type Confidence = 'high' | 'medium' | 'low';

/** A single stored value in the vault. */
export interface VaultEntry {
  /** uuid v4. */
  id: string;
  category: VaultCategory;
  /** Named bucket within the category, e.g. 'openai', 'supabase', 'custom'. */
  type: string;
  /** User-given label, e.g. 'work', 'prod'. Null when unnamed. */
  name: string | null;
  /** Original env var name, e.g. 'OPENAI_API_KEY'. */
  envVarName: string;
  /** The actual value. NEVER logged, printed, or put in an error message. */
  value: string;
  /** Matched provider id (e.g. 'openai'), or null. */
  provider: string | null;
  /** Is this the default entry for its type? */
  isDefault: boolean;
  /** Paths / some config — don't auto-inject across machines. */
  isMachineLocal: boolean;
  /** ISO 8601. */
  addedAt: string;
  /** ISO 8601, or null if never validated. */
  lastValidated: string | null;
  /** null = not yet checked. */
  isValid: boolean | null;
  /** User-defined free tags. */
  tags: string[];
}

/** A custom type the user created (persisted, suggested in future flows). */
export interface UserDefinedType {
  id: string;
  category: VaultCategory;
  /** Stable id-ish name, e.g. 'my-company-internal'. */
  name: string;
  displayName: string;
  createdAt: string;
}

/** The decrypted on-disk vault document. */
export interface VaultFile {
  version: 2;
  entries: VaultEntry[];
  userTypes: UserDefinedType[];
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

/** Output of the classification engine for a single env var. */
export interface ClassificationResult {
  category: VaultCategory;
  /** Detected provider or generic category name (e.g. 'openai', 'custom'). */
  type: string;
  /** Matched provider id (e.g. 'openai'), or null. Mirrors VaultEntry.provider. */
  provider: string | null;
  confidence: Confidence;
  /** Should the value be masked in display? */
  isSecret: boolean;
  /** Paths flag — machine-local values aren't injected cross-machine. */
  isMachineLocal: boolean;
  /** Human-readable explanation, shown in review screens. */
  reasoning: string;
}

/** A ranked type suggestion for the `kf add` type search. */
export interface RankedType {
  type: string;
  displayName: string;
  category: VaultCategory;
  isUserDefined: boolean;
  /** 0–1, higher = better match for the partial input. */
  score: number;
}

// ---------------------------------------------------------------------------
// Matching (kf clone)
// ---------------------------------------------------------------------------

export type MatchType = 'exact' | 'alias' | 'provider' | null;

/** Result of matching one env var name against the vault. */
export interface MatchResult {
  envVarName: string;
  matched: boolean;
  /** Null if not matched. The chosen entry (default, else most recent). */
  entry: VaultEntry | null;
  matchType: MatchType;
  /** True when several entries matched and none was marked default. */
  ambiguous: boolean;
}

// ---------------------------------------------------------------------------
// Env writing (kf clone)
// ---------------------------------------------------------------------------

export interface ResolvedEnvVar {
  name: string;
  value: string;
  source: 'vault' | 'user-input' | 'default';
}

export interface WriteEnvResult {
  /** Var names written to .env. */
  written: string[];
  /** Var names skipped (no value resolved). */
  skipped: string[];
  /** Absolute path to the written .env. */
  envPath: string;
  /** Was .gitignore created or modified? */
  gitignoreUpdated: boolean;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface ValidationResult {
  isValid: boolean;
  /** e.g. '401 Unauthorized', 'Network error'. Null on success. */
  reason: string | null;
  latencyMs: number;
  /** ISO 8601. */
  checkedAt: string;
}
