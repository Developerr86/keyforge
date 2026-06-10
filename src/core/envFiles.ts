// Reads ACTUAL .env files (with real values) from a project directory.
//
// This is distinct from core/env.ts, which is the Phase 1 detect-only scanner
// for .env.example placeholders (and must not be modified — Rule 3). This module
// parses real values for `kf fetch` to import into the vault.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Env files we read, in priority order. Earlier files win on duplicate names. */
export const ENV_FILES = [
  '.env',
  '.env.local',
  '.env.development.local',
  '.env.production.local',
];

export interface ParsedEnvVar {
  name: string;
  value: string;
  /** The file this var was first seen in. */
  file: string;
}

export interface EnvFileScan {
  /** Unique vars (first occurrence wins). */
  vars: ParsedEnvVar[];
  /** Files actually present and read. */
  files: string[];
  /** Per-file counts for the scan summary. */
  perFile: Array<{ file: string; found: number; duplicates: number }>;
  /** Total duplicate occurrences skipped across all files. */
  totalDuplicates: number;
}

/** Strip a single layer of matching surrounding quotes from a raw value. */
function unquote(raw: string): string {
  const v = raw.trim();
  if (v.length >= 2) {
    const first = v[0];
    const last = v[v.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return v.slice(1, -1);
    }
  }
  return v;
}

/** Parse KEY=VALUE lines from a single env file's content. */
export function parseEnvFileContent(content: string, file: string): ParsedEnvVar[] {
  const out: ParsedEnvVar[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!match) continue;
    const name = match[1];
    if (!name) continue;
    out.push({ name, value: unquote(match[2] ?? ''), file });
  }
  return out;
}

/** Example/template files that enumerate the vars a project needs. */
export const ENV_EXAMPLE_FILES = [
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
  '.env.local.example',
];

export interface EnvExampleScan {
  /** All var names declared in the example file, in order. */
  names: string[];
  /** The example file that was read, relative to dir, or null if none. */
  file: string | null;
}

/**
 * Read the var NAMES a project declares it needs from its first present
 * env-example file. Unlike core/env.ts (which filters to secrets), this returns
 * every declared name so `kf clone` can match URLs/ids/config too.
 */
export function readEnvExampleNames(dir: string): EnvExampleScan {
  for (const file of ENV_EXAMPLE_FILES) {
    const full = path.join(dir, file);
    if (!existsSync(full)) continue;
    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const names: string[] = [];
    const seen = new Set<string>();
    for (const v of parseEnvFileContent(content, file)) {
      if (seen.has(v.name)) continue;
      seen.add(v.name);
      names.push(v.name);
    }
    return { names, file };
  }
  return { names: [], file: null };
}

/** Scan a project directory's env files into a deduplicated set of vars. */
export function readProjectEnvFiles(dir: string): EnvFileScan {
  const seen = new Map<string, ParsedEnvVar>();
  const files: string[] = [];
  const perFile: EnvFileScan['perFile'] = [];
  let totalDuplicates = 0;

  for (const file of ENV_FILES) {
    const full = path.join(dir, file);
    if (!existsSync(full)) continue;
    files.push(file);

    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }

    const parsed = parseEnvFileContent(content, file);
    let duplicates = 0;
    for (const v of parsed) {
      if (seen.has(v.name)) {
        duplicates++;
        totalDuplicates++;
        continue;
      }
      seen.set(v.name, v);
    }
    perFile.push({ file, found: parsed.length, duplicates });
  }

  return { vars: [...seen.values()], files, perFile, totalDuplicates };
}
