// Writes a project's .env file from resolved values, and protects it via
// .gitignore. This is the write layer that graduates Phase 1's detect-only
// env.ts (which is NOT modified — Rule 3).
//
// Rule 2: this module does NOT import from src/vault. It accepts already-resolved
// plain values; resolving them from the vault is the CLI's job.

import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import type { ResolvedEnvVar, WriteEnvResult } from '../shared/types.js';
import { parseEnvFileContent } from './envFiles.js';

/** Quote a value for .env if it contains whitespace or comment/quote chars. */
function formatValue(value: string): string {
  if (/[\s#'"]/.test(value)) {
    return `"${value.replace(/(["\\])/g, '\\$1')}"`;
  }
  return value;
}

/** Does the .gitignore content already ignore `.env`? */
function gitignoreCoversEnv(content: string): boolean {
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue;
    const pat = line.replace(/^\//, '').replace(/\/$/, '');
    if (pat === '.env' || pat === '.env*' || pat === '*.env' || pat === '.env.*') return true;
  }
  return false;
}

/** Ensure `.env` is git-ignored. Returns whether .gitignore was created/changed. */
function protectGitignore(projectDir: string): boolean {
  const giPath = path.join(projectDir, '.gitignore');
  if (existsSync(giPath)) {
    let content = '';
    try {
      content = readFileSync(giPath, 'utf8');
    } catch {
      return false;
    }
    if (gitignoreCoversEnv(content)) return false;
    const prefix = content.length > 0 && !content.endsWith('\n') ? '\n' : '';
    appendFileSync(giPath, `${prefix}\n# Added by KeyForge\n.env\n`);
    return true;
  }
  writeFileSync(giPath, '# Added by KeyForge\n.env\n');
  return true;
}

/**
 * Write resolved env vars to projectDir/.env. Existing keys are preserved (never
 * overwritten); only new keys are appended. Vars with no value are skipped.
 * Always ensures .env is git-ignored.
 */
export async function writeEnv(
  projectDir: string,
  resolved: ResolvedEnvVar[],
): Promise<WriteEnvResult> {
  const envPath = path.join(projectDir, '.env');

  let existingContent = '';
  const existingNames = new Set<string>();
  if (existsSync(envPath)) {
    try {
      existingContent = readFileSync(envPath, 'utf8');
      for (const v of parseEnvFileContent(existingContent, '.env')) existingNames.add(v.name);
    } catch {
      /* unreadable — treat as empty, but don't clobber below if write fails */
    }
  }

  const written: string[] = [];
  const skipped: string[] = [];
  const newLines: string[] = [];
  const seen = new Set<string>();

  for (const r of resolved) {
    if (!r.value || r.value.trim() === '') {
      skipped.push(r.name);
      continue;
    }
    if (existingNames.has(r.name) || seen.has(r.name)) {
      skipped.push(r.name);
      continue;
    }
    seen.add(r.name);
    newLines.push(`${r.name}=${formatValue(r.value)}`);
    written.push(r.name);
  }

  // Only touch .env if there's something to add (or a file already exists).
  if (newLines.length > 0 || existingContent !== '') {
    let content = existingContent;
    if (newLines.length > 0) {
      if (content !== '' && !content.endsWith('\n')) content += '\n';
      content += newLines.join('\n') + '\n';
    }
    // 0600: .env holds secrets (best-effort on Windows).
    writeFileSync(envPath, content, { mode: 0o600 });
  }

  const gitignoreUpdated = written.length > 0 ? protectGitignore(projectDir) : false;

  return { written, skipped, envPath, gitignoreUpdated };
}
