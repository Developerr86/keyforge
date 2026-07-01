// Frontend mirror of the CLI/daemon contracts (src/shared/types.ts).
// Kept in sync by hand — the GUI depends on these shapes, the CLI owns them.

export type VaultCategory = 'api-keys' | 'urls' | 'ids' | 'config' | 'paths';
export type Confidence = 'high' | 'medium' | 'low';
export type MatchType = 'exact' | 'alias' | 'provider' | null;
export type OpenTarget = 'vscode' | 'terminal' | 'none';

/** A vault entry as exposed over the daemon (never includes the value). */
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

export interface DaemonMatchView {
  envVarName: string;
  matched: boolean;
  matchType: MatchType;
  ambiguous: boolean;
  entry: DaemonEntryView | null;
  value: string | null;
}

export interface ClassificationResult {
  category: VaultCategory;
  type: string;
  provider: string | null;
  confidence: Confidence;
  isSecret: boolean;
  isMachineLocal: boolean;
  reasoning: string;
}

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

export interface ValidationResult {
  isValid: boolean;
  reason: string | null;
  latencyMs: number;
  checkedAt: string;
}

/** Payload to create a vault entry (mirrors Omit<VaultEntry,'id'|'addedAt'>). */
export interface NewVaultEntry {
  category: VaultCategory;
  type: string;
  name: string | null;
  envVarName: string;
  value: string;
  provider: string | null;
  isDefault: boolean;
  isMachineLocal: boolean;
  lastValidated: string | null;
  isValid: boolean | null;
  tags: string[];
}

// --- CLI (§6A) result shapes ------------------------------------------------

export interface StackSummary {
  type: string;
  manager?: string;
  strategy?: string;
}

export interface DryRunEnvVar {
  name: string;
  source: 'vault' | 'would-prompt' | 'existing';
  vaultType?: string;
  machineLocal?: boolean;
}

export interface DryRunPreview {
  cloneStep: { description: string; wouldExecute: string } | null;
  stacksDetected: string[];
  installCommands: string[];
  envVars: DryRunEnvVar[];
  launchStep: string | null;
}

/** The CLI's JSON envelope: either ok with fields, or an error. */
export type CliEnvelope<T> = ({ ok: true } & T) | { ok: false; error: { code: string; message: string } };

export interface DryRunResult {
  ok: boolean;
  command?: string;
  dryRun?: boolean;
  preview?: DryRunPreview;
  error?: { code: string; message: string };
}

export interface CloneResult {
  ok: boolean;
  command?: string;
  version?: string;
  repoUrl?: string;
  projectDir?: string;
  stacks?: StackSummary[];
  installResults?: { stack: string; success: boolean; error?: string }[];
  env?: unknown;
  unresolvedEnvVars?: string[];
  warnings?: string[];
  error?: { code: string; message: string };
}

export interface RunResult extends CloneResult {}

export interface WriteEnvResult {
  ok: boolean;
  command?: string;
  written?: string[];
  skipped?: string[];
  envPath?: string;
  gitignoreUpdated?: boolean;
  error?: { code: string; message: string };
}

// --- Daemon handshake / status ----------------------------------------------

export interface DaemonStatus {
  running: boolean;
  socket: string | null;
  pid: number | null;
}

export type UnlockOutcome =
  | { ok: true; status: DaemonStatus }
  | { ok: false; code: string; message: string };

// --- GUI-local state --------------------------------------------------------

export interface CloneHistoryEntry {
  repoUrl: string;
  dest: string;
  timestamp: string;
  outcome: 'success' | 'failure';
}

/** How the GUI opens a finished project. 'folder' reveals it in the OS file
 * manager; 'vscode' uses the `vscode://file/…` URL scheme. (The CLI's
 * vscode/terminal launch isn't reusable from the webview without a dedicated
 * `kf open` command, so the GUI offers this portable subset — see context.md.) */
export type GuiOpenTarget = 'vscode' | 'folder' | 'none';

export interface GuiSettings {
  defaultOpen: GuiOpenTarget;
  clipboardMonitoring: boolean;
  theme: 'light' | 'dark' | 'system';
}
