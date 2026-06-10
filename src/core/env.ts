// Credential detection. Phase 1 is *detect-only*: it reports which API keys a
// project appears to need. It does NOT write .env or prompt for values.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { KeyDetectionResult, RequiredKey } from '../shared/types.js';
import { detectProvider, looksLikeSecret } from './providers.js';

const ENV_EXAMPLE_FILES = ['.env.example', '.env.sample', '.env.template', '.env.dist', '.env.local.example'];
const DOC_FILES = ['README.md', 'README', 'README.rst', 'SETUP.md', 'CONTRIBUTING.md', '.env.example'];

/** A value is a placeholder if it's empty or obviously a stand-in. */
function isPlaceholderValue(value: string): boolean {
  const v = value.trim().replace(/^["']|["']$/g, '');
  if (v === '') return true;
  // Wrapped in <...>, contains a run of x's (xxxxx), or common stand-in words.
  if (/^<.*>$/.test(v)) return true;
  if (/x{3,}/i.test(v)) return true;
  return /(your|my[-_]?(key|token|secret)|placeholder|changeme|change[-_]me|todo|here|example|insert|replace|dummy|sample|\.\.\.)/i.test(
    v,
  );
}

/** Parse KEY=VALUE lines from an env-example file into candidate keys. */
function parseEnvExample(content: string, file: string): RequiredKey[] {
  const keys: RequiredKey[] = [];
  const seen = new Set<string>();

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;

    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!match) continue;

    const name = match[1];
    const value = match[2] ?? '';
    if (!name || seen.has(name)) continue;

    // Only surface things that look like secrets and lack a real value.
    if (looksLikeSecret(name) && isPlaceholderValue(value)) {
      seen.add(name);
      keys.push({ name, source: 'env-example', provider: detectProvider(name), file });
    }
  }

  return keys;
}

/**
 * Scan README/docs for env-var-looking tokens that weren't already found in an
 * env example file. Intentionally conservative to limit false positives.
 */
function scanDocForKeys(content: string, file: string, alreadyFound: Set<string>): RequiredKey[] {
  const keys: RequiredKey[] = [];
  const seen = new Set<string>();

  // ALL_CAPS_WITH_UNDERSCORES tokens, 4+ chars, that look like secrets.
  for (const match of content.matchAll(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g)) {
    const name = match[1];
    if (!name || name.length < 4) continue;
    if (alreadyFound.has(name) || seen.has(name)) continue;
    if (!looksLikeSecret(name)) continue;

    seen.add(name);
    keys.push({ name, source: 'readme', provider: detectProvider(name), file });
  }

  return keys;
}

/**
 * Detect the credentials a project at `dir` appears to require.
 * Returns env-example keys first (most reliable), then README-only finds.
 */
export function detectRequiredKeys(dir: string): KeyDetectionResult {
  const keys: RequiredKey[] = [];
  const envExampleFiles: string[] = [];
  const scannedDocs: string[] = [];
  const foundNames = new Set<string>();

  // 1) Env example files (authoritative).
  for (const file of ENV_EXAMPLE_FILES) {
    const full = path.join(dir, file);
    if (!existsSync(full)) continue;
    envExampleFiles.push(file);
    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    for (const key of parseEnvExample(content, file)) {
      if (foundNames.has(key.name)) continue;
      foundNames.add(key.name);
      keys.push(key);
    }
  }

  // 2) README / docs (supplementary, deduped against env-example finds).
  for (const file of DOC_FILES) {
    if (file === '.env.example') continue; // already handled above
    const full = path.join(dir, file);
    if (!existsSync(full)) continue;
    scannedDocs.push(file);
    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    for (const key of scanDocForKeys(content, file, foundNames)) {
      if (foundNames.has(key.name)) continue;
      foundNames.add(key.name);
      keys.push(key);
    }
  }

  return { keys, envExampleFiles, scannedDocs };
}
