// Post-setup launch. Opens the project in an editor or a new terminal.

import { execa } from 'execa';
import type { OpenTarget } from '../shared/types.js';

export interface LaunchResult {
  opened: boolean;
  /** Human-readable note about what happened (or why it didn't). */
  message: string;
}

/** Open the project per the user's choice. Never throws — returns a result. */
export async function launchProject(projectPath: string, target: OpenTarget): Promise<LaunchResult> {
  if (target === 'none') {
    return { opened: false, message: 'Skipped opening the project.' };
  }

  if (target === 'vscode') {
    try {
      // `code` is a shell shim (code.cmd on Windows) — needs shell: true.
      await execa('code', [projectPath], { shell: true });
      return { opened: true, message: 'Opened in VS Code.' };
    } catch {
      return {
        opened: false,
        message: 'Could not launch VS Code. Is the `code` command on your PATH? (VS Code → Shell Command: Install \'code\' command)',
      };
    }
  }

  // target === 'terminal'
  try {
    if (process.platform === 'win32') {
      await execa('cmd', ['/c', 'start', 'cmd', '/k', `cd /d ${projectPath}`], { shell: true });
    } else if (process.platform === 'darwin') {
      await execa('open', ['-a', 'Terminal', projectPath]);
    } else {
      // Best-effort on Linux; many terminals support -e / --working-directory.
      await execa('x-terminal-emulator', ['--working-directory', projectPath]);
    }
    return { opened: true, message: 'Opened a new terminal in the project directory.' };
  } catch {
    return {
      opened: false,
      message: `Could not open a terminal automatically. cd into ${projectPath} to get started.`,
    };
  }
}
