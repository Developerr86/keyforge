// Shared env-resolution for `kf clone` and `kf run` (CLI layer).
//
// Produces the EnvResolution that core/setup.ts writes: it matches an .env.example
// against the vault, injects matches, prompts for the rest, warns on machine-local
// paths (Security Rule 8 / Phase 3 §3d), and — for `kf run` — skips vars already
// present in .env with a real value (merge mode). Three modes:
//   interactive — full prompts + UI (kf clone / kf run)
//   dryRun      — read-only; builds preview rows only, no writes, no value prompts
//   json        — read-only matching; injects vault matches silently, no prompts
//
// This lives in src/cli (not src/core) because it touches the vault and prompts.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnvFileContent, readEnvExampleNames } from '../core/envFiles.js';
import { classifyVar } from '../vault/classify.js';
import { matchEnvVars } from '../vault/match.js';
import * as store from '../vault/store.js';
import { MissingInputError } from '../shared/errors.js';
import type {
  DryRunEnvVar,
  EnvResolution,
  MatchResult,
  ResolveEnvVars,
  ResolvedEnvVar,
  VaultEntry,
} from '../shared/types.js';
import { ensureVaultUnlocked, type VaultKey } from './vaultSession.js';
import { ui } from './ui/output.js';
import { promptConfirm, promptEnvValue } from './ui/prompts.js';

function padName(s: string, n = 22): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

/** A value already filled in (not an empty/placeholder stand-in). */
function isRealValue(v: string): boolean {
  const t = v.trim();
  if (t === '') return false;
  if (/^<.*>$/.test(t)) return false;
  if (/^x{3,}$/i.test(t)) return false;
  if (/^(your|change[-_]?me|placeholder|todo|replace[-_]?me|example|dummy|sample)\b/i.test(t)) {
    return false;
  }
  return true;
}

export interface ExistingEnv {
  /** Every name present in .env, with its raw value. */
  values: Map<string, string>;
  /** Names present with a real (non-placeholder, non-empty) value. */
  realNames: Set<string>;
}

/** Read the project's existing `.env` (if any). */
export function readExistingEnv(dest: string): ExistingEnv {
  const values = new Map<string, string>();
  const realNames = new Set<string>();
  const p = path.join(dest, '.env');
  if (existsSync(p)) {
    let content = '';
    try {
      content = readFileSync(p, 'utf8');
    } catch {
      /* unreadable — treat as empty */
    }
    for (const v of parseEnvFileContent(content, '.env')) {
      values.set(v.name, v.value);
      if (isRealValue(v.value)) realNames.add(v.name);
    }
  }
  return { values, realNames };
}

export interface EnvMergeAnalysis {
  exampleFile: string | null;
  names: string[];
  /** Distinct vars already present in .env. */
  existingCount: number;
  /** Example names that need adding (not present with a real value). */
  missing: string[];
}

/** Used by `kf run` to phrase the merge-mode confirmation prompt. */
export function analyzeEnvForMerge(dest: string): EnvMergeAnalysis {
  const example = readEnvExampleNames(dest);
  const existing = readExistingEnv(dest);
  const missing = example.names.filter((n) => !existing.realNames.has(n));
  return {
    exampleFile: example.file,
    names: example.names,
    existingCount: existing.values.size,
    missing,
  };
}

function vaultTypeLabel(entry: VaultEntry): string {
  return `${entry.type}${entry.name ? ' › ' + entry.name : ''}`;
}

export interface EnvResolverOptions {
  dest: string;
  json: boolean;
  dryRun: boolean;
}

/**
 * Build the {@link ResolveEnvVars} callback core/setup.ts invokes after install.
 * Returns null only when there is genuinely nothing to do.
 */
export function makeEnvResolver(opts: EnvResolverOptions): ResolveEnvVars {
  const verbose = !opts.json && !opts.dryRun;

  return async (exampleFile, names): Promise<EnvResolution | null> => {
    const existing = readExistingEnv(opts.dest);
    const mergeMode = existing.values.size > 0;

    // Vars still needed (not already present in .env with a real value).
    const needed = names.filter((n) => !existing.realNames.has(n));

    // --- Acquire a read-only vault key for matching. ---
    let key: VaultKey = null;
    const haveVault = store.vaultExists();
    if (haveVault) {
      if (store.isMasterPasswordSet() && opts.json) {
        throw new MissingInputError(
          'The vault is password-protected and cannot be unlocked in --json mode.',
        );
      }
      key = await ensureVaultUnlocked(); // machine-key → null; password → prompt (never in json)
    }

    const matches: MatchResult[] = haveVault
      ? await matchEnvVars(needed, key)
      : needed.map((n) => ({
          envVarName: n,
          matched: false as const,
          entry: null,
          matchType: null,
          ambiguous: false,
        }));

    // --- Preview rows for every declared name. ---
    const matchByName = new Map(matches.map((m) => [m.envVarName, m]));
    const previewVars: DryRunEnvVar[] = names.map((name) => {
      if (existing.realNames.has(name)) return { name, source: 'existing' };
      const m = matchByName.get(name);
      if (m?.matched && m.entry) {
        return {
          name,
          source: 'vault',
          vaultType: vaultTypeLabel(m.entry),
          machineLocal: m.entry.isMachineLocal,
        };
      }
      return { name, source: 'would-prompt' };
    });

    // --- Dry-run: preview only, no prompts, no writes. ---
    if (opts.dryRun) {
      return {
        exampleFile,
        resolved: [],
        prompted: [],
        fromVault: previewVars.filter((p) => p.source === 'vault').map((p) => p.name),
        skipped: [],
        machineLocalInjected: false,
        machineLocalSkipped: [],
        mergeMode,
        previewVars,
      };
    }

    if (verbose) {
      ui.blank();
      ui.step('Setting up .env');
      ui.blank();
      for (const m of matches) {
        if (m.matched && m.entry) {
          ui.success(
            `${padName(m.envVarName)} ${ui.label.dim('→ matched vault (' + vaultTypeLabel(m.entry) + ')')}  will inject`,
          );
          if (m.ambiguous) {
            ui.dim(`  multiple ${m.entry.type} entries and no default — using the most recent`);
          }
        } else {
          ui.info(`${ui.label.dim('·')} ${padName(m.envVarName)} ${ui.label.dim('→ not in vault')}  will prompt`);
        }
      }
    }

    const resolved: ResolvedEnvVar[] = [];
    const fromVault: string[] = [];
    const prompted: string[] = [];
    const skipped: string[] = [];

    const matchedEntries = matches.filter((m) => m.matched && m.entry);
    const normalMatched = matchedEntries.filter((m) => !m.entry!.isMachineLocal);
    const machineLocalMatched = matchedEntries.filter((m) => m.entry!.isMachineLocal);

    for (const m of normalMatched) {
      resolved.push({ name: m.envVarName, value: m.entry!.value, source: 'vault' });
      fromVault.push(m.envVarName);
    }

    // --- Machine-local path warning (Phase 3 §3d). ---
    let machineLocalInjected = false;
    const machineLocalSkipped: string[] = [];
    if (machineLocalMatched.length > 0) {
      let inject = true; // --json injects silently and sets the flag
      if (verbose) {
        ui.blank();
        ui.warn('The following vars are machine-local paths from your vault.');
        ui.dim('They may not be valid on other machines or in CI.');
        ui.blank();
        for (const m of machineLocalMatched) {
          ui.info(
            `${padName(m.envVarName)} ${ui.label.dim(m.entry!.value + '   (path — machine-local)')}`,
          );
        }
        ui.blank();
        inject = await promptConfirm('Inject them into .env anyway?', true);
      }
      if (inject) {
        machineLocalInjected = true;
        for (const m of machineLocalMatched) {
          resolved.push({ name: m.envVarName, value: m.entry!.value, source: 'vault' });
          fromVault.push(m.envVarName);
        }
      } else {
        for (const m of machineLocalMatched) machineLocalSkipped.push(m.envVarName);
      }
    }

    // --- Unmatched vars: prompt (interactive) or record as unset (json). ---
    const unmatched = matches.filter((m) => !m.matched);
    if (opts.json) {
      for (const m of unmatched) skipped.push(m.envVarName);
    } else if (unmatched.length === 0) {
      if (verbose && matches.length > 0) {
        ui.blank();
        ui.success(`All ${matches.length} env var(s) matched from vault.`);
      }
    } else {
      ui.blank();
      ui.info(`${unmatched.length} value(s) need your input:`);
      let haveVaultNow = haveVault;
      for (const m of unmatched) {
        const cls = classifyVar(m.envVarName, '');
        const typeLabel = cls.provider ? `${cls.category} — ${cls.type}` : cls.category;
        ui.blank();
        ui.info(ui.label.bold(m.envVarName) + ui.label.dim(`  (${typeLabel})`));
        const value = await promptEnvValue('  Enter value', cls.isSecret);
        if (value.trim() === '') {
          ui.dim('  skipped (no value entered)');
          skipped.push(m.envVarName);
          continue;
        }
        resolved.push({ name: m.envVarName, value, source: 'user-input' });
        prompted.push(m.envVarName);

        if (await promptConfirm('  Save to vault?', true)) {
          if (!haveVaultNow) {
            key = await ensureVaultUnlocked();
            haveVaultNow = true;
          }
          await store.vaultAdd(
            {
              category: cls.category,
              type: cls.type,
              name: null,
              envVarName: m.envVarName,
              value,
              provider: cls.provider,
              isDefault: false,
              isMachineLocal: cls.isMachineLocal,
              lastValidated: null,
              isValid: null,
              tags: [],
            },
            key,
          );
        }
      }
    }

    return {
      exampleFile,
      resolved,
      prompted,
      fromVault,
      skipped,
      machineLocalInjected,
      machineLocalSkipped,
      mergeMode,
      previewVars,
    };
  };
}
