// `kf add [type]` — add an entry to the vault.
//
// Security: a value is NEVER taken from argv (Rules 1/5). The single positional
// is treated as a TYPE; if it looks like a secret value it is discarded with a
// warning and the user is prompted to re-enter it via hidden input. A second
// positional (a value) is always discarded.

import { classifyVar, guessType, rankTypes } from '../../vault/classify.js';
import { detectProviderByValue, getProvider } from '../../core/providers.js';
import * as store from '../../vault/store.js';
import type { VaultCategory } from '../../shared/types.js';
import { ui } from '../ui/output.js';
import { ensureVaultUnlocked } from '../vaultSession.js';
import {
  promptConfirmGuess,
  promptEntryName,
  promptEnvVarName,
  promptNewTypeCategory,
  promptSecretValue,
  promptTypeSearch,
} from '../ui/prompts.js';

/** Heuristic: does this positional argument look like a leaked secret value? */
export function looksLikeLeakedValue(arg: string): boolean {
  if (detectProviderByValue(arg)) return true;
  if (guessType(arg)) return true;
  if (arg.length >= 20) return true;
  // Real type names are short and tame; anything else is suspicious.
  return !/^[A-Za-z][A-Za-z0-9 _-]{0,40}$/.test(arg);
}

const LEAK_WARNING =
  '⚠ Passing secrets as CLI arguments is insecure (they appear in shell history). Value discarded. Please enter it at the prompt.';

/** Default env var name for a type — provider canonical name, else uppercased type. */
function defaultEnvVarName(type: string, provider: string | null): string {
  const p = provider ? getProvider(provider) : undefined;
  if (p && p.envVarNames[0]) return p.envVarNames[0];
  return type.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

interface ResolvedType {
  type: string;
  category: VaultCategory;
  provider: string | null;
}

export async function runAddCommand(typeArg?: string, valueArg?: string): Promise<void> {
  ui.banner();

  // A value passed as the 2nd positional is always a leak — discard it.
  if (valueArg !== undefined) ui.warn(LEAK_WARNING);

  // The 1st positional is a type — unless it looks like a value.
  let startType: string | undefined;
  if (typeArg !== undefined) {
    if (looksLikeLeakedValue(typeArg)) ui.warn(LEAK_WARNING);
    else startType = typeArg.trim();
  }

  const key = await ensureVaultUnlocked();

  // Always collect the value via hidden input.
  ui.blank();
  const value = await promptSecretValue();
  const cls = classifyVar('', value);

  // Resolve the type.
  const resolved = await resolveType(startType, value, cls.category, key);

  // Optional name + env var mapping.
  ui.blank();
  const name = await promptEntryName();
  const envVarName = await promptEnvVarName(defaultEnvVarName(resolved.type, resolved.provider));

  const entry = await store.vaultAdd(
    {
      category: resolved.category,
      type: resolved.type,
      name,
      envVarName,
      value,
      provider: resolved.provider,
      isDefault: false,
      isMachineLocal: resolved.category === 'paths',
      lastValidated: null,
      isValid: null,
      tags: [],
    },
    key,
  );

  ui.blank();
  const label = resolved.provider ? getProvider(resolved.provider)?.displayName ?? resolved.type : resolved.type;
  ui.success(`Added ${label} entry to vault (${envVarName})`);
  ui.dim(`  ${ui.mask(value)}${entry.isDefault ? '   ★ default for ' + resolved.type : ''}`);
}

/** Work out the final type/category/provider through the appropriate flow. */
async function resolveType(
  startType: string | undefined,
  value: string,
  fallbackCategory: VaultCategory,
  key: string | null,
): Promise<ResolvedType> {
  // Flow A/B — the user named a type explicitly.
  if (startType) {
    const provider = getProvider(startType.toLowerCase());
    if (provider) {
      return { type: provider.name, category: 'api-keys', provider: provider.name };
    }
    // Unknown/custom type — register it so it's suggested next time.
    await store.addUserType(
      { category: fallbackCategory, name: startType, displayName: startType },
      key,
    );
    return { type: startType, category: fallbackCategory, provider: null };
  }

  // Flow C/D — guess from the value, confirm if confident enough.
  const cls = classifyVar('', value);
  if (cls.confidence !== 'low' && cls.provider) {
    const displayName = getProvider(cls.provider)?.displayName ?? cls.type;
    if (await promptConfirmGuess(displayName)) {
      return { type: cls.type, category: cls.category, provider: cls.provider };
    }
  }

  // Manual type search.
  return manualTypeSearch(fallbackCategory, key);
}

async function manualTypeSearch(fallbackCategory: VaultCategory, key: string | null): Promise<ResolvedType> {
  const userTypes = await store.getUserTypes(key);
  ui.blank();
  const picked = await promptTypeSearch((term) => rankTypes(term, undefined, userTypes));

  if (picked.kind === 'existing') {
    const provider = getProvider(picked.type);
    return {
      type: picked.type,
      category: provider ? 'api-keys' : picked.category,
      provider: provider?.name ?? null,
    };
  }

  // Creating a brand-new type.
  const category = await promptNewTypeCategory(fallbackCategory);
  await store.addUserType({ category, name: picked.type, displayName: picked.type }, key);
  return { type: picked.type, category, provider: null };
}
