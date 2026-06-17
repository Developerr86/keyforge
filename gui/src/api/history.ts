// Wrappers for the recent-clones history (gui-history.json, no secrets).

import { invoke } from '@tauri-apps/api/core';

export interface HistoryEntry {
  repo_url: string;
  dest: string;
  timestamp: string;
  outcome: string;
}

export async function getCloneHistory(): Promise<HistoryEntry[]> {
  return invoke('get_clone_history');
}

export async function recordClone(
  repoUrl: string,
  dest: string,
  outcome: 'success' | 'failure',
): Promise<void> {
  return invoke('record_clone', {
    repoUrl,
    dest,
    timestamp: new Date().toISOString(),
    outcome,
  });
}
