// Custom window chrome (the OS titlebar is disabled via `decorations: false`).
// A brushed-metal strip that doubles as the drag region, with metal
// minimize / maximize / close controls wired to the Tauri window API. It also
// tracks the maximized state so the frame can drop its rounded corners when the
// window is snapped to full screen.

import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';

const win = getCurrentWindow();

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const sync = () => win.isMaximized().then(setMaximized).catch(() => {});
    sync();
    win.onResized(sync).then((u) => (unlisten = u)).catch(() => {});
    return () => unlisten?.();
  }, []);

  // Drive the window-frame corner radius from the maximized state.
  useEffect(() => {
    document.documentElement.dataset.maximized = String(maximized);
  }, [maximized]);

  return (
    <div className="titlebar" data-tauri-drag-region>
      <div className="titlebar-brand" data-tauri-drag-region />

      <div className="titlebar-controls">
        <button className="tb-btn" onClick={() => win.minimize()} aria-label="Minimize" title="Minimize">
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
            <rect x="1" y="5" width="9" height="1.4" rx="0.5" fill="currentColor" />
          </svg>
        </button>
        <button
          className="tb-btn"
          onClick={() => win.toggleMaximize()}
          aria-label={maximized ? 'Restore' : 'Maximize'}
          title={maximized ? 'Restore' : 'Maximize'}
        >
          {maximized ? (
            <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
              <rect x="2.2" y="0.8" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
              <rect x="0.8" y="2.2" width="7" height="7" rx="1.2" fill="#0000" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
              <rect x="1" y="1" width="9" height="9" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          )}
        </button>
        <button className="tb-btn close" onClick={() => win.close()} aria-label="Close" title="Close">
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
            <path d="M1.5 1.5 L9.5 9.5 M9.5 1.5 L1.5 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
