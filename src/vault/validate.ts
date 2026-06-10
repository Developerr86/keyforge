// Provider API key validators.
//
// Each validator makes the cheapest, lowest-privilege request that proves a key
// is live, sending ONLY the auth header(s) the provider requires (Security 9).
// Validators NEVER throw — a network failure becomes a clean ValidationResult.
//
// This module is vault-agnostic: it only checks a value. Persisting the result
// (entry.lastValidated / entry.isValid) is the caller's job via vaultUpdate.

import type { ValidationResult } from '../shared/types.js';

const TIMEOUT_MS = 5000;

/** Provider ids we can actually validate against a live endpoint. */
export const VALIDATABLE_PROVIDERS = ['openai', 'anthropic', 'github'] as const;

function now(): string {
  return new Date().toISOString();
}

interface RawCheck {
  ok: boolean;
  /** HTTP status, or 0 when the request never completed. */
  status: number;
  statusText: string;
  /** Set only on transport failure (DNS/timeout/offline). */
  networkError?: string;
}

/** Perform a GET with a hard timeout. Resolves (never rejects) to a RawCheck. */
async function get(url: string, headers: Record<string, string>): Promise<RawCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    return { ok: res.ok, status: res.status, statusText: res.statusText };
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      statusText: '',
      networkError: aborted ? 'Timed out' : 'Network error — check your connection',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Map a RawCheck + latency into a ValidationResult. */
function toResult(check: RawCheck, latencyMs: number): ValidationResult {
  if (check.networkError) {
    return { isValid: false, reason: check.networkError, latencyMs, checkedAt: now() };
  }
  if (check.ok) {
    return { isValid: true, reason: null, latencyMs, checkedAt: now() };
  }
  const reason =
    check.status === 401 || check.status === 403
      ? `${check.status} Unauthorized — key rejected`
      : check.status === 429
        ? 'Rate limited — try again shortly'
        : `${check.status} ${check.statusText}`.trim();
  return { isValid: false, reason, latencyMs, checkedAt: now() };
}

async function timed(fn: () => Promise<RawCheck>): Promise<ValidationResult> {
  const start = performance.now();
  const check = await fn();
  return toResult(check, Math.round(performance.now() - start));
}

// --- Per-provider validators ------------------------------------------------

async function validateOpenAI(key: string): Promise<ValidationResult> {
  return timed(() =>
    get('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` }),
  );
}

async function validateAnthropic(key: string): Promise<ValidationResult> {
  // anthropic-version is mandatory for the request to be accepted; it carries
  // no user data, so it's within the "only what the provider requires" rule.
  return timed(() =>
    get('https://api.anthropic.com/v1/models', {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    }),
  );
}

async function validateGitHub(key: string): Promise<ValidationResult> {
  // GitHub rejects requests without a User-Agent — required, not optional.
  return timed(() =>
    get('https://api.github.com/user', {
      Authorization: `Bearer ${key}`,
      'User-Agent': 'KeyForge',
    }),
  );
}

/**
 * Validate a key for a known provider. Returns a clean result for unknown
 * providers rather than throwing.
 */
export async function validateKey(providerName: string, value: string): Promise<ValidationResult> {
  switch (providerName) {
    case 'openai':
      return validateOpenAI(value);
    case 'anthropic':
      return validateAnthropic(value);
    case 'github':
      return validateGitHub(value);
    default:
      return {
        isValid: false,
        reason: 'No validator for this provider',
        latencyMs: 0,
        checkedAt: now(),
      };
  }
}

/** Can this provider be validated against a live endpoint? */
export function canValidate(providerName: string | null): boolean {
  return providerName != null && (VALIDATABLE_PROVIDERS as readonly string[]).includes(providerName);
}
