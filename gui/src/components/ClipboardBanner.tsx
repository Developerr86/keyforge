// Dismissible banner shown when a repo URL is detected in the clipboard
// (Phase 4 §8.2). Listens for the Rust `clipboard-repo-url` event; respects the
// user's clipboard-monitoring setting.

import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useSettings } from '../state/settings';
import { Download } from 'lucide-react';

export function ClipboardBanner({ onClone }: { onClone: (url: string) => void }) {
  const { settings } = useSettings();
  const [url, setUrl] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    const un = listen<string>('clipboard-repo-url', (e) => {
      setUrl(e.payload);
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);

  if (!settings.clipboardMonitoring || !url || url === dismissed) return null;

  return (
    <div className="banner">
      <span className="banner-icon"><Download size={18} /></span>
      <div className="banner-body">
        <strong>Repo URL detected</strong>
        <span className="muted ellipsis">{url}</span>
      </div>
      <button className="btn primary sm" onClick={() => onClone(url)}>
        Clone with KeyForge
      </button>
      <button className="link sm" onClick={() => setDismissed(url)}>
        Dismiss
      </button>
    </div>
  );
}
