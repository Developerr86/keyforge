// Interactive prompt definitions. All Inquirer usage lives here.

import { select, input, confirm, password, checkbox } from '@inquirer/prompts';
import search from '@inquirer/search';
import path from 'node:path';
import type {
  OpenTarget,
  PythonEnvStrategy,
  RankedType,
  VaultCategory,
} from '../../shared/types.js';

/**
 * Ask where to clone. Offers "here" (cwd/repoName) or a custom directory.
 * Returns an absolute destination path.
 */
export async function promptDestination(repoName: string): Promise<string> {
  const defaultDest = path.resolve(process.cwd(), repoName);

  const where = await select({
    message: `Where should KeyForge clone ${repoName}?`,
    choices: [
      { name: `Here  ${defaultDest}`, value: 'here' },
      { name: 'A different directory…', value: 'other' },
    ],
  });

  if (where === 'here') return defaultDest;

  const custom = await input({
    message: 'Destination path:',
    default: defaultDest,
  });
  return path.resolve(custom.trim() || defaultDest);
}

/** Ask whether to overwrite / reuse a non-empty destination. */
export async function promptOverwrite(dest: string): Promise<boolean> {
  return confirm({
    message: `"${dest}" already exists and isn't empty. Pick a different folder instead?`,
    default: true,
  });
}

/**
 * Ask how to install a Python project's dependencies. Defaults to a local
 * .venv (safest); also offers global, conda, and uv.
 */
export async function promptPythonEnv(stackLabel: string): Promise<PythonEnvStrategy> {
  return select<PythonEnvStrategy>({
    message: `How should KeyForge install ${stackLabel} dependencies?`,
    choices: [
      { name: 'Local virtual env (.venv) — recommended', value: 'venv' },
      { name: 'Globally (system Python)', value: 'global' },
      { name: 'Conda environment', value: 'conda' },
      { name: 'uv environment', value: 'uv' },
    ],
    default: 'venv',
  });
}

/**
 * After a required tool is found unavailable, ask whether to pick a different
 * environment. Returns true to re-select, false to continue anyway.
 */
export async function promptReselectEnv(tool: string): Promise<boolean> {
  return confirm({
    message: `Choose a different environment instead of ${tool}? (No = try ${tool} anyway)`,
    default: true,
  });
}

/** Ask for a conda environment name. */
export async function promptCondaEnvName(defaultName: string): Promise<string> {
  const name = await input({
    message: 'Conda environment name:',
    default: defaultName,
  });
  return name.trim() || defaultName;
}

/** Ask how to open the project once setup finishes. */
export async function promptOpenTarget(): Promise<OpenTarget> {
  return select<OpenTarget>({
    message: 'Open the project when setup is done?',
    choices: [
      { name: 'VS Code', value: 'vscode' },
      { name: 'New terminal here', value: 'terminal' },
      { name: 'No, just finish', value: 'none' },
    ],
    default: 'vscode',
  });
}

// ---------------------------------------------------------------------------
// Phase 2 — vault prompts
// ---------------------------------------------------------------------------

/** Hidden input for a secret value. Always used — values never come from argv. */
export async function promptSecretValue(message = 'Enter the value:'): Promise<string> {
  for (;;) {
    const value = await password({ message, mask: '*' });
    if (value.trim() !== '') return value.trim();
    // empty → re-ask (an empty secret is never what the user means)
  }
}

/** First-run setup: offer to set a master password, or use machine-key fallback. */
export async function promptFirstRunMasterPassword(): Promise<string | null> {
  const choice = await select<'set' | 'skip'>({
    message: 'Protect your vault with a master password?',
    choices: [
      { name: 'Set a master password (recommended)', value: 'set' },
      {
        name: 'Skip — encrypt with a machine-derived key (less secure, no prompt)',
        value: 'skip',
      },
    ],
    default: 'set',
  });
  if (choice === 'skip') return null;

  for (;;) {
    const pw = await password({ message: 'New master password:', mask: '*' });
    if (pw.trim() === '') {
      continue;
    }
    const again = await password({ message: 'Confirm master password:', mask: '*' });
    if (pw === again) return pw;
    // mismatch → loop and try again (handled by caller's UI for messaging)
  }
}

/** Prompt to unlock an existing password-protected vault. */
export async function promptMasterPassword(): Promise<string> {
  return password({ message: 'Master password:', mask: '*' });
}

/** Confirm an auto-detected type guess (Flow C/D). */
export async function promptConfirmGuess(displayName: string): Promise<boolean> {
  return confirm({ message: `This looks like a ${displayName} key. Is that right?`, default: true });
}

/** Optional label for an entry (e.g. "work", "personal"). Null when skipped. */
export async function promptEntryName(): Promise<string | null> {
  const name = await input({
    message: "Name this entry? (optional — e.g. 'work', 'personal')",
  });
  const trimmed = name.trim();
  return trimmed === '' ? null : trimmed;
}

/** Which env var name this entry maps to (defaulted from the provider registry). */
export async function promptEnvVarName(defaultName: string): Promise<string> {
  const name = await input({ message: 'Which env var name does this map to?', default: defaultName });
  return name.trim() || defaultName;
}

/** Result of the type-search prompt. */
export type TypeSearchResult =
  | { kind: 'existing'; type: string; category: VaultCategory }
  | { kind: 'new'; type: string };

/**
 * Real-time type search. `rank(term)` returns ranked candidates as the user
 * types. Selecting the trailing item creates a new type from the current term.
 */
export async function promptTypeSearch(
  rank: (term: string) => RankedType[],
): Promise<TypeSearchResult> {
  const answer = await search<TypeSearchResult>({
    message: 'Search for a type (or create a new one):',
    source: (term) => {
      const t = (term ?? '').trim();
      const ranked = rank(t);
      const choices = ranked.map((r) => ({
        name: `${r.displayName}  ${r.category}${r.isUserDefined ? '  (custom)' : ''}`,
        value: { kind: 'existing', type: r.type, category: r.category } as TypeSearchResult,
      }));
      if (t !== '' && !ranked.some((r) => r.type.toLowerCase() === t.toLowerCase())) {
        choices.push({
          name: `Create new type "${t}"…`,
          value: { kind: 'new', type: t } as TypeSearchResult,
        });
      }
      return choices;
    },
  });
  return answer;
}

/** When creating a brand-new type, which category does it belong to? */
export async function promptNewTypeCategory(defaultCategory: VaultCategory): Promise<VaultCategory> {
  return select<VaultCategory>({
    message: 'Which category is this type?',
    choices: [
      { name: 'API keys / secrets', value: 'api-keys' },
      { name: 'URLs / endpoints', value: 'urls' },
      { name: 'IDs', value: 'ids' },
      { name: 'Config', value: 'config' },
      { name: 'Paths', value: 'paths' },
    ],
    default: defaultCategory,
  });
}

// ---------------------------------------------------------------------------
// kf vault — navigation prompts
// ---------------------------------------------------------------------------

export interface MenuChoice<T> {
  name: string;
  value: T;
  description?: string;
}

/** Generic single-select menu used throughout the vault browser. */
export async function promptMenu<T>(
  message: string,
  choices: Array<MenuChoice<T>>,
  pageSize = 12,
): Promise<T> {
  return select<T>({ message, choices, pageSize, loop: false });
}

/** Edit an entry's mutable fields (never the value). Returns the patch. */
export async function promptEditEntry(current: {
  name: string | null;
  envVarName: string;
  tags: string[];
}): Promise<{ name: string | null; envVarName: string; tags: string[] }> {
  const name = await input({ message: 'Name (blank to clear):', default: current.name ?? '' });
  const envVarName = await input({ message: 'Env var name:', default: current.envVarName });
  const tagsRaw = await input({ message: 'Tags (comma-separated):', default: current.tags.join(', ') });
  return {
    name: name.trim() === '' ? null : name.trim(),
    envVarName: envVarName.trim() || current.envVarName,
    tags: tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t !== ''),
  };
}

/** Confirm a destructive delete. Defaults to NO. */
export async function promptConfirmDelete(label: string): Promise<boolean> {
  return confirm({ message: `Delete ${label}? This cannot be undone.`, default: false });
}

/** Generic yes/no confirmation. */
export async function promptConfirm(message: string, defaultValue = false): Promise<boolean> {
  return confirm({ message, default: defaultValue });
}

// ---------------------------------------------------------------------------
// kf clone — env injection prompts
// ---------------------------------------------------------------------------

/**
 * Prompt for an unmatched env var's value. Secrets use hidden input; plain
 * config/URLs use visible input. Returns '' if the user skips (empty).
 */
export async function promptEnvValue(label: string, secret: boolean): Promise<string> {
  if (secret) {
    return password({ message: `${label}:`, mask: '*' });
  }
  const v = await input({ message: `${label}:` });
  return v.trim();
}

// ---------------------------------------------------------------------------
// kf fetch — import prompts
// ---------------------------------------------------------------------------

export interface CategoryChoice {
  category: VaultCategory;
  label: string;
  count: number;
  /** Pre-checked? config/paths default to unchecked (skip). */
  defaultChecked: boolean;
}

/** Which categories to import (multi-select, with sensible defaults). */
export async function promptCategorySelection(items: CategoryChoice[]): Promise<VaultCategory[]> {
  return checkbox<VaultCategory>({
    message: 'What would you like to import? (space to toggle, enter to confirm)',
    choices: items.map((i) => ({
      name: `${i.label} (${i.count})`,
      value: i.category,
      checked: i.defaultChecked,
    })),
  });
}

/** For a chosen category: import everything, or pick items individually. */
export async function promptImportMode(label: string): Promise<'all' | 'individual'> {
  return select<'all' | 'individual'>({
    message: `${label}: import all, or choose individually?`,
    choices: [
      { name: 'Import all', value: 'all' },
      { name: 'Choose individually', value: 'individual' },
    ],
    default: 'all',
  });
}

/** Pick individual items within a category. Returns the selected var names. */
export async function promptItemSelection(
  label: string,
  items: Array<{ name: string; detail: string }>,
): Promise<string[]> {
  return checkbox<string>({
    message: `${label} — choose entries to import`,
    choices: items.map((i) => ({ name: `${i.name}  ${i.detail}`, value: i.name, checked: true })),
  });
}

/** Resolve a name collision with an existing vault entry. */
export async function promptDuplicateResolution(
  envVarName: string,
  addedAt: string,
): Promise<'replace' | 'keep-both' | 'skip'> {
  return select<'replace' | 'keep-both' | 'skip'>({
    message: `${envVarName} is already in your vault (added ${addedAt.slice(0, 10)}).`,
    choices: [
      { name: 'Skip — keep the existing one', value: 'skip' },
      { name: 'Keep both', value: 'keep-both' },
      { name: 'Replace the existing one', value: 'replace' },
    ],
    default: 'skip',
  });
}
