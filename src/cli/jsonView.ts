// JSON serialisers for the --json output contracts (Phase 3 §6).
//
// These turn Core Engine results into the exact shapes the future GUI depends on.
// They live in src/cli because --json is a presentation concern (Rule 3). Values
// from the vault are NEVER serialised here (Rule 5).

import { summarizeStack } from '../core/setup.js';
import type {
  DetectedStack,
  EnvSetupResult,
  InstallOutcome,
  PythonEnvStrategy,
  VaultEntry,
} from '../shared/types.js';

export function stacksJson(stacks: DetectedStack[], strategy: PythonEnvStrategy): unknown[] {
  return stacks.map((s) => summarizeStack(s, strategy));
}

export function installResultsJson(
  outcomes: InstallOutcome[],
  strategy: PythonEnvStrategy,
): unknown[] {
  return outcomes.map((o) => {
    const out: Record<string, unknown> = {
      stack: summarizeStack(o.stack, strategy).type,
      success: o.success,
    };
    if (o.audit) out.auditVulnerabilities = o.audit.vulnerabilities;
    if (!o.success && o.error) out.error = o.error;
    return out;
  });
}

export function envJson(
  env: EnvSetupResult | null,
  opts: { includeMergeMode: boolean },
): unknown {
  if (!env) return null;
  const out: Record<string, unknown> = {
    varsTotal: env.varsTotal,
    varsFromVault: env.varsFromVault,
    varsPrompted: env.varsPrompted,
    varsSkipped: env.varsSkipped,
    envPath: env.envPath,
    gitignoreUpdated: env.gitignoreUpdated,
    machineLocalInjected: env.machineLocalInjected,
    machineLocalSkipped: env.machineLocalSkipped,
  };
  if (opts.includeMergeMode) out.mergeMode = env.mergeMode;
  return out;
}

export function errorEnvelope(code: string, message: string): {
  ok: false;
  error: { code: string; message: string };
} {
  return { ok: false, error: { code, message } };
}

/** Full vault-entry view for `kf vault --json`. The `value` is NEVER included. */
export function vaultEntryJson(e: VaultEntry): unknown {
  return {
    id: e.id,
    category: e.category,
    type: e.type,
    name: e.name,
    envVarName: e.envVarName,
    provider: e.provider,
    isDefault: e.isDefault,
    isMachineLocal: e.isMachineLocal,
    addedAt: e.addedAt,
    lastValidated: e.lastValidated,
    isValid: e.isValid,
    tags: e.tags,
  };
}

/** Compact key view for `kf keys list --json` (no value). */
export function keysListEntryJson(e: VaultEntry): unknown {
  return {
    envVarName: e.envVarName,
    type: e.type,
    name: e.name,
    isValid: e.isValid,
    lastValidated: e.lastValidated,
  };
}
