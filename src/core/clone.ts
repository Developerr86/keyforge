// Git clone logic. Zero CLI dependencies — pure Core Engine.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import { CloneError } from '../shared/errors.js';

/** Derive a sensible folder name from a git URL. */
export function repoNameFromUrl(repoUrl: string): string {
  // Strip trailing slashes and a .git suffix, then take the last path segment.
  const cleaned = repoUrl.trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  const segments = cleaned.split(/[\/:]/).filter(Boolean);
  const last = segments[segments.length - 1];
  return last && last.length > 0 ? last : 'repo';
}

/**
 * Validate that a string looks like a clone-able git URL.
 * Accepts https(s), git@ (scp-like), git:// and ssh:// forms.
 */
export function isLikelyGitUrl(repoUrl: string): boolean {
  const url = repoUrl.trim();
  if (/^(https?|git|ssh):\/\//i.test(url)) return true;
  if (/^[\w.-]+@[\w.-]+:.+/.test(url)) return true; // git@github.com:owner/repo.git
  return false;
}

/** True if the directory does not exist, or exists but is empty. */
export function isDestinationUsable(dest: string): boolean {
  if (!existsSync(dest)) return true;
  try {
    return readdirSync(dest).length === 0;
  } catch {
    return false;
  }
}

export interface CloneOptions {
  repoUrl: string;
  destination: string;
  /** Called with progress percent (0-100) when available. */
  onProgress?: (percent: number) => void;
}

/**
 * Clone `repoUrl` into `destination`. Returns the absolute path on success.
 * Throws {@link CloneError} with a human-readable message on failure.
 */
export async function cloneRepo(opts: CloneOptions): Promise<string> {
  const { repoUrl, destination, onProgress } = opts;
  const dest = path.resolve(destination);

  if (!isLikelyGitUrl(repoUrl)) {
    throw new CloneError(
      `"${repoUrl}" does not look like a git URL. Expected something like https://github.com/owner/repo`,
    );
  }

  if (!isDestinationUsable(dest)) {
    throw new CloneError(
      `Destination "${dest}" already exists and is not empty. Choose a different folder or clear it first.`,
    );
  }

  const git = simpleGit({
    progress({ progress }) {
      onProgress?.(progress);
    },
  });

  try {
    await git.clone(repoUrl, dest);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new CloneError(`Failed to clone ${repoUrl}.\n${detail.trim()}`);
  }

  return dest;
}
