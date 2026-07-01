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

// ---------------------------------------------------------------------------
// Phase 3 — Shared setup pipeline (kf clone + kf run), --dry-run, --json
// ---------------------------------------------------------------------------

/**
 * One resolved-or-pending env var, as produced by the CLI's vault-match step
 * and consumed by {@link runSetup} to write `.env` and build the dry-run preview.
 */
export interface EnvResolution {
  /** The env-example file the names came from (relative to projectDir). */
  exampleFile: string;
  /** Values ready to write to `.env` (from vault or user input). */
  resolved: ResolvedEnvVar[];
  /** Var names that had no value (unmatched + user-declined). */
  prompted: string[];
  /** Names matched from the vault. */
  fromVault: string[];
  /** Names skipped because the user declined to enter a value. */
  skipped: string[];
  /** Was at least one isMachineLocal path injected? */
  machineLocalInjected: boolean;
  /** Names of isMachineLocal vars the user declined to inject. */
  machineLocalSkipped: string[];
  /** True when an existing `.env` was merged (kf run). */
  mergeMode: boolean;
  /** Per-var preview rows for --dry-run / --json preview output. */
  previewVars: DryRunEnvVar[];
}

/**
 * Optional callback the CLI passes to {@link runSetup} so the (interactive,
 * vault-bound) env resolution happens at the right point in the pipeline —
 * after install, before launch — without `runSetup` importing the CLI or the
 * vault. Returns null to skip env injection entirely (e.g. user declined merge).
 */
export type ResolveEnvVars = (
  exampleFile: string,
  names: string[],
) => Promise<EnvResolution | null>;

export interface SetupOptions {
  /** Absolute path to the project root. */
  projectDir: string;
  /** If true, no writes, no subprocesses — populate the preview instead. */
  dryRun: boolean;
  /** If true, suppress all console output from this module. */
  json: boolean;
  /** Skip the install step. */
  noInstall: boolean;
  /** Skip the env injection step. */
  noEnv: boolean;
  /**
   * Skip vault matching: detect `.env.example` names but do not resolve them
   * against the vault or write `.env`. The declared names come back in
   * {@link SetupResult.unresolvedEnvVars} for the caller (the GUI) to resolve
   * via the daemon and write with `kf write-env`. Phase 4 §6. Additive — when
   * unset, the Phase 3 behaviour is unchanged.
   */
  noVaultMatch?: boolean;
  /**
   * Where to open the project after setup. Omit to defer the choice to the
   * CLI's `resolveOpenTarget` hook (so the prompt keeps its end-of-flow spot).
   */
  openIn?: OpenTarget;
  /**
   * Pre-detected stacks. If omitted, runSetup detects them. The CLI pre-detects
   * so it can prompt for a Python strategy before calling runSetup.
   */
  stacks?: DetectedStack[];
  /** Python strategy, if already determined by a prompt in the CLI. */
  pythonStrategy?: PythonEnvStrategy;
  /** Conda env name, if the strategy is conda. */
  pythonEnvName?: string;
  /**
   * CLI-provided env resolver (vault match + prompts). Called after install,
   * before launch. Omitted → `.env.example` names are returned unresolved.
   */
  resolveEnvVars?: ResolveEnvVars;
}

export interface SetupResult {
  projectDir: string;
  stacks: DetectedStack[];
  installResults: InstallOutcome[];
  /** null if noEnv or no .env.example. */
  envResult: EnvSetupResult | null;
  /** null if openIn === 'none'. */
  launchResult: LaunchResultLike | null;
  /** Populated only when dryRun === true. */
  dryRunPreview: DryRunPreview | null;
  /** Non-fatal issues to surface to the user. */
  warnings: string[];
  /**
   * Set when noEnv is false, no resolver ran, and a .env.example exists — the
   * declared var names for the CLI to handle. Empty otherwise.
   */
  unresolvedEnvVars: string[];
}

export interface EnvSetupResult {
  varsTotal: number;
  varsFromVault: number;
  varsPrompted: number;
  /** unmatched + user declined to enter. */
  varsSkipped: number;
  envPath: string;
  gitignoreUpdated: boolean;
  /** true if any isMachineLocal vars were injected. */
  machineLocalInjected: boolean;
  /** names of isMachineLocal vars the user declined. */
  machineLocalSkipped: string[];
  /** true if an existing .env was merged (kf run). */
  mergeMode: boolean;
}

/** Mirror of core/launch.ts LaunchResult, declared here to avoid a CLI→core type leak. */
export interface LaunchResultLike {
  opened: boolean;
  message: string;
}

export interface DryRunStep {
  description: string;
  wouldExecute: string;
}

export interface DryRunEnvVar {
  name: string;
  source: 'vault' | 'would-prompt' | 'existing';
  /** e.g. "openai › work". */
  vaultType?: string;
  machineLocal?: boolean;
}

export interface DryRunPreview {
  /** null for kf run (no clone). */
  cloneStep: DryRunStep | null;
  stacksDetected: string[];
  installCommands: string[];
  envVars: DryRunEnvVar[];
  launchStep: string | null;
}

/** Generic JSON success/error envelope written to stdout in --json mode. */
export type JsonOutput<T> =
  | ({ ok: true } & T)
  | { ok: false; error: { code: string; message: string } };

// ---------------------------------------------------------------------------
// Phase 4 — Daemon protocol (kf daemon ↔ GUI, see KEYFORGE_PHASE4 §5/§6)
// ---------------------------------------------------------------------------

/**
 * Vault operations the daemon serves over its local socket. Every op maps 1:1
 * to an existing vault function — the daemon adds no new vault logic, it only
 * holds the derived key across calls (Phase 4 Rule 2).
 */
export type DaemonOp =
  | 'vault.list' // payload: { category?: VaultCategory } → DaemonEntryView[] (no values)
  | 'vault.get' // payload: { id: string } → DaemonEntryView | null (no value)
  | 'vault.show' // payload: { id: string } → { value: string } (decrypted)
  | 'vault.add' // payload: Omit<VaultEntry,'id'|'addedAt'> → DaemonEntryView
  | 'vault.update' // payload: { id: string; patch: Partial<VaultEntry> } → DaemonEntryView
  | 'vault.delete' // payload: { id: string } → { id: string }
  | 'vault.setDefault' // payload: { type: string; id: string } → { type, id }
  | 'vault.matchEnvVars' // payload: { envVarNames: string[] } → DaemonMatchView[]
  | 'vault.validateKey' // payload: { id: string } → ValidationResult
  | 'vault.classify' // payload: { name: string; value: string } → ClassificationResult
  | 'vault.changeMasterPassword' // payload: { newPassword: string } → { success: true }
  | 'vault.disableMasterPassword' // payload: {} → { success: true }
  | 'vault.scanEnv' // payload: { dir: string } → { scannedFiles: string[], classified: DaemonScanEnvView[] }
  | 'shutdown'; // payload: {} → { stopped: true }

/** One request line on the daemon socket. */
export interface DaemonRequest {
  /** Client-generated id, echoed back so responses can be matched out of order. */
  id: string;
  op: DaemonOp;
  payload?: unknown;
}

/** One response line on the daemon socket. */
export interface DaemonResponse {
  id: string;
  ok: boolean;
  /** Present when ok === true. */
  result?: unknown;
  /** Present when ok === false. */
  error?: { code: string; message: string };
}

/**
 * A vault entry as exposed over the daemon socket. Deliberately omits `value`
 * — only `vault.show` ever returns a decrypted value (Security Rule 4).
 */
export interface DaemonEntryView {
  id: string;
  category: VaultCategory;
  type: string;
  name: string | null;
  envVarName: string;
  provider: string | null;
  isDefault: boolean;
  isMachineLocal: boolean;
  addedAt: string;
  lastValidated: string | null;
  isValid: boolean | null;
  tags: string[];
}

/**
 * The result of matching one declared env var name against the vault. Carries
 * the resolved `value` for a match because the GUI clone flow (§6) hands these
 * straight to `kf write-env`; only matched entries include it.
 */
export interface DaemonMatchView {
  envVarName: string;
  matched: boolean;
  matchType: MatchType;
  ambiguous: boolean;
  entry: DaemonEntryView | null;
  /** The resolved value for a matched entry; null when unmatched. */
  value: string | null;
}

/**
 * Result of scanning an env file, meant for the GUI review modal.
 * Includes the value so the GUI can eventually submit it for import.
 */
export interface DaemonScanEnvView {
  name: string;
  value: string;
  category: VaultCategory;
  type: string;
  confidence: Confidence;
  isSecret: boolean;
  isMachineLocal: boolean;
  alreadyInVault: boolean;
}
