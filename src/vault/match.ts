// Matches env var names (from a project's .env.example) against vault entries.
// Used by the upgraded `kf clone` pipeline to auto-inject known values.

import * as store from './store.js';
import type { VaultUnlock } from './store.js';
import { findProviderByEnvName, detectProviderByName } from '../core/providers.js';
import type { MatchResult, MatchType, VaultEntry } from '../shared/types.js';

/** Pick the best entry from candidates: the default, else the most recent. */
function pickEntry(candidates: VaultEntry[]): { entry: VaultEntry; ambiguous: boolean } {
  const def = candidates.find((e) => e.isDefault);
  if (def) return { entry: def, ambiguous: false };
  // No default — newest wins (entries are sorted oldest→newest by the store).
  const newest = [...candidates].sort((a, b) => a.addedAt.localeCompare(b.addedAt)).at(-1)!;
  return { entry: newest, ambiguous: candidates.length > 1 };
}

function noMatch(envVarName: string): MatchResult {
  return { envVarName, matched: false, entry: null, matchType: null, ambiguous: false };
}

/**
 * Match each env var name against the vault. Matching, in priority order:
 *   1. exact    — same env var name as a stored entry
 *   2. alias    — the requested name is a known alias/canonical of a provider,
 *                 and the vault has an entry for that provider
 *   3. provider — the requested name's tokens map to a provider the vault has
 */
export async function matchEnvVars(
  envVarNames: string[],
  masterPassword?: VaultUnlock,
): Promise<MatchResult[]> {
  const all = await store.vaultList(undefined, masterPassword);
  const results: MatchResult[] = [];

  for (const name of envVarNames) {
    const upper = name.toUpperCase();

    // 1) Exact env var name.
    const exact = all.filter((e) => e.envVarName.toUpperCase() === upper);
    if (exact.length > 0) {
      const { entry, ambiguous } = pickEntry(exact);
      results.push({ envVarName: name, matched: true, entry, matchType: 'exact', ambiguous });
      continue;
    }

    // 2/3) Resolve a provider for the requested name, then match by provider.
    const aliasProvider = findProviderByEnvName(name); // canonical or alias
    const nameProvider = aliasProvider ?? detectProviderByName(name);
    if (nameProvider) {
      const byProvider = all.filter((e) => e.provider === nameProvider.name);
      if (byProvider.length > 0) {
        const { entry, ambiguous } = pickEntry(byProvider);
        const matchType: MatchType = aliasProvider ? 'alias' : 'provider';
        results.push({ envVarName: name, matched: true, entry, matchType, ambiguous });
        continue;
      }
    }

    results.push(noMatch(name));
  }

  return results;
}
