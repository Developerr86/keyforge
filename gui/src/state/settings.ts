// GUI settings — open-in preference, clipboard monitoring, theme. These are not
// secrets (Step 8), so they live in the WebView's persistent localStorage rather
// than the vault. A tiny external store so the nav, Settings page, and clipboard
// watcher all see the same values.

import { useSyncExternalStore } from 'react';
import type { GuiSettings } from '../types';

const KEY = 'keyforge.settings';
const DEFAULTS: GuiSettings = {
  defaultOpen: 'vscode',
  clipboardMonitoring: true,
  theme: 'dark',
};

function load(): GuiSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<GuiSettings>) };
  } catch {
    /* ignore corrupt settings */
  }
  return DEFAULTS;
}

let current = load();
const listeners = new Set<() => void>();

export function setSettings(patch: Partial<GuiSettings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage full / unavailable — keep in-memory */
  }
  listeners.forEach((l) => l());
}

export function useSettings(): { settings: GuiSettings; setSettings: typeof setSettings } {
  const settings = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
  return { settings, setSettings };
}
