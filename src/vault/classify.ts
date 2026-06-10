// The classification engine — the brain of Phase 2.
//
// Pure functions, no I/O, no vault access, no prompts. Every incoming env var
// (from `kf add`, `kf fetch`, or `kf clone`) passes through here to determine
// its category, type, and whether it should be treated as a secret.
//
// Rule 4: classification logic lives ONLY here. Do not duplicate it elsewhere.

import type {
  ClassificationResult,
  Confidence,
  RankedType,
  UserDefinedType,
  VaultCategory,
} from '../shared/types.js';
import {
  PROVIDERS,
  detectProviderByName,
  detectProviderByValue,
} from '../core/providers.js';

// --- Small text helpers -----------------------------------------------------

/** Split a var name into space-separated UPPERCASE tokens for word matching. */
function tokenizeUpper(name: string): string {
  return name
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Whole-word test against the tokenized name. `word` may itself contain spaces. */
function nameHas(spaced: string, words: string[]): boolean {
  const padded = ` ${spaced} `;
  return words.some((w) => padded.includes(` ${w} `));
}

/** Shannon entropy of a string, in bits per character. */
export function entropyPerChar(s: string): number {
  if (s.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const c of counts.values()) {
    const p = c / s.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

const URLISH = /:\/\//;
const URL_SCHEME = /^(https?|wss?|ftp|redis|mongodb(\+srv)?|postgres(ql)?|mysql|amqp|grpc):\/\//i;

/** Does the value look like a filesystem path? */
function looksLikePath(value: string): boolean {
  const v = value.trim();
  if (v === '') return false;
  if (URLISH.test(v)) return false; // a URL, not a path
  return (
    v.startsWith('/') ||
    v.startsWith('./') ||
    v.startsWith('../') ||
    v.startsWith('~/') ||
    v.startsWith('.\\') ||
    v.startsWith('..\\') ||
    /^[A-Za-z]:[\\/]/.test(v) // C:\ or C:/
  );
}

/**
 * A short, structured slug/uuid-ish value (an ID), not a random secret.
 * Short values are always ID-like — per-char entropy is unreliable on short
 * strings (all-unique chars look "random"). The entropy guard only kicks in for
 * long values, where a high-entropy blob is more likely a secret than an ID.
 */
function looksLikeId(value: string): boolean {
  const v = value.trim();
  if (v === '' || v.length > 64 || /\s/.test(v)) return false;
  if (v.length < 20) return true; // short, no spaces → structured ID
  return entropyPerChar(v) < 3.5;
}

// --- Name-pattern groups (from the §4 decision tree) ------------------------

const SECRET_NAME =
  /\b(API ?KEY|APIKEY|SECRET|TOKEN|ACCESS ?KEY|PRIVATE ?KEY|CLIENT ?SECRET|AUTH ?TOKEN|BEARER|SERVICE ?KEY|PASSWORD|PASSWD|CREDENTIAL|DSN)\b/;
const URL_NAME = /\b(URL|URI|HOST|ENDPOINT|BASE ?URL|WEBHOOK|ORIGIN|DOMAIN)\b/;
const PATH_NAME = /\b(PATH|DIR|FOLDER|FILE|ROOT|DIRECTORY|LOCATION)\b/;
const ID_NAME =
  /\b(ID|UID|UUID|MODEL|PROJECT|ORG|ORGANIZATION|WORKSPACE|TENANT|ACCOUNT|APP ?ID|CLIENT ?ID)\b/;

/** Generic fallback type name for a category when no provider/type is detected. */
const GENERIC_TYPE: Record<VaultCategory, string> = {
  'api-keys': 'custom',
  urls: 'custom',
  ids: 'custom',
  config: 'config',
  paths: 'path',
};

// --- Core classifier --------------------------------------------------------

/**
 * Classify a single env var by both name and value. Evaluates the category
 * decision tree in order (§4); first match wins.
 */
export function classifyVar(name: string, value: string): ClassificationResult {
  const spaced = tokenizeUpper(name);
  const v = (value ?? '').trim();
  const hasSecretName = SECRET_NAME.test(spaced);
  const isIdName = ID_NAME.test(spaced) && !hasSecretName;

  // 1) API KEY ---------------------------------------------------------------
  const providerByValue = v ? detectProviderByValue(v) : null;
  const providerByName = detectProviderByName(name);

  // High-entropy heuristic, guarded so it doesn't swallow URLs, paths, or
  // clearly-ID-named values.
  const entropySecret =
    v.length >= 20 &&
    !/\s/.test(v) &&
    !URL_SCHEME.test(v) &&
    !URLISH.test(v) &&
    !looksLikePath(v) &&
    !isIdName &&
    entropyPerChar(v) >= 3.5;

  if (hasSecretName || providerByValue || (providerByName && !isIdName) || entropySecret) {
    let type = GENERIC_TYPE['api-keys'];
    let provider: string | null = null;
    let confidence: Confidence;
    let why: string;

    if (providerByValue) {
      type = providerByValue.name;
      provider = providerByValue.name;
      confidence = 'high';
      why = `Value matches the ${providerByValue.displayName} key format.`;
    } else if (providerByName) {
      type = providerByName.name;
      provider = providerByName.name;
      confidence = 'medium';
      why = `Name matches the ${providerByName.displayName} provider.`;
    } else if (hasSecretName) {
      confidence = 'medium';
      why = 'Name contains a secret keyword (key/token/secret/…).';
    } else {
      confidence = 'low';
      why = 'High-entropy value with no recognised provider pattern.';
    }

    return {
      category: 'api-keys',
      type,
      provider,
      confidence,
      isSecret: true,
      isMachineLocal: false,
      reasoning: why,
    };
  }

  // 2) URL -------------------------------------------------------------------
  if (URL_SCHEME.test(v) || URLISH.test(v) || URL_NAME.test(spaced)) {
    const byValue = v ? detectProviderByName(v) : null; // host-based service hint
    const type = providerByName?.name ?? byValue?.name ?? GENERIC_TYPE.urls;
    const valueBased = URL_SCHEME.test(v) || URLISH.test(v);
    return {
      category: 'urls',
      type,
      provider: providerByName?.name ?? byValue?.name ?? null,
      confidence: valueBased ? 'high' : 'medium',
      isSecret: false,
      isMachineLocal: false,
      reasoning: valueBased
        ? 'Value is a URL/connection string.'
        : 'Name indicates a URL/endpoint.',
    };
  }

  // 3) PATH ------------------------------------------------------------------
  if (looksLikePath(v) || PATH_NAME.test(spaced)) {
    const valueBased = looksLikePath(v);
    return {
      category: 'paths',
      type: GENERIC_TYPE.paths,
      provider: null,
      confidence: valueBased ? 'high' : 'medium',
      isSecret: false,
      isMachineLocal: true,
      reasoning: valueBased
        ? 'Value looks like a filesystem path (machine-local).'
        : 'Name indicates a filesystem path (machine-local).',
    };
  }

  // 4) ID --------------------------------------------------------------------
  if (isIdName && (v === '' || looksLikeId(v))) {
    return {
      category: 'ids',
      type: providerByName?.name ?? GENERIC_TYPE.ids,
      provider: providerByName?.name ?? null,
      confidence: 'medium',
      isSecret: false,
      isMachineLocal: false,
      reasoning: 'Name indicates an identifier and the value is structured (not random).',
    };
  }

  // 5) CONFIG (everything else) ---------------------------------------------
  return {
    category: 'config',
    type: GENERIC_TYPE.config,
    provider: null,
    confidence: 'low',
    isSecret: false,
    isMachineLocal: false,
    reasoning: 'No secret, URL, path, or ID signal — treated as configuration.',
  };
}

/**
 * Guess a type from a value alone (used by `kf add` when no type is given).
 * Returns null when confidence is 'low' — caller should ask the user instead.
 */
export function guessType(value: string): ClassificationResult | null {
  const result = classifyVar('', value);
  if (result.confidence === 'low') return null;
  return result;
}

// --- Type search ranking (kf add) ------------------------------------------

/** Levenshtein edit distance (small strings only). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (curr[j - 1] ?? 0) + 1,
        (prev[j] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    prev = curr;
  }
  return prev[b.length] ?? 0;
}

/** Score a single candidate type name against the partial input (0–1). */
function scoreMatch(partial: string, type: string, displayName: string): number {
  const p = partial.toLowerCase();
  if (p === '') return 0.1; // neutral baseline so everything is listed
  const t = type.toLowerCase();
  const d = displayName.toLowerCase();
  if (t === p || d === p) return 1;
  if (t.startsWith(p) || d.startsWith(p)) return 0.9;
  if (t.includes(p) || d.includes(p)) return 0.7;
  const dist = Math.min(levenshtein(p, t), levenshtein(p, d));
  const longest = Math.max(p.length, t.length);
  const sim = 1 - dist / longest;
  return sim >= 0.5 ? sim * 0.6 : 0; // only fuzzy-match reasonably close strings
}

/**
 * Rank type suggestions for a partial input. Built-in (provider) types are
 * listed before user-defined types at the same score. `userTypes` is passed in
 * by the caller (this module stays pure / vault-free).
 */
export function rankTypes(
  partial: string,
  category?: VaultCategory,
  userTypes: UserDefinedType[] = [],
): RankedType[] {
  const builtins: RankedType[] = PROVIDERS.filter(
    (p) => !category || p.category === category,
  ).map((p) => ({
    type: p.name,
    displayName: p.displayName,
    category: p.category,
    isUserDefined: false,
    score: scoreMatch(partial, p.name, p.displayName),
  }));

  const custom: RankedType[] = userTypes
    .filter((t) => !category || t.category === category)
    .map((t) => ({
      type: t.name,
      displayName: t.displayName,
      category: t.category,
      isUserDefined: true,
      score: scoreMatch(partial, t.name, t.displayName),
    }));

  return [...builtins, ...custom]
    .filter((r) => r.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Built-ins before user-defined at equal score.
      if (a.isUserDefined !== b.isUserDefined) return a.isUserDefined ? 1 : -1;
      return a.displayName.localeCompare(b.displayName);
    });
}
