// Small shared helpers for the clone/run commands: structured-error emission,
// open-target normalisation, error→envelope mapping, and stack rendering.

import { isKeyForgeError } from '../shared/errors.js';
import type { DetectedStack, OpenTarget } from '../shared/types.js';
import { ui, emitJson } from './ui/output.js';
import { errorEnvelope } from './jsonView.js';

/** Emit a structured error (json) or render a human one, then set exit code 1. */
export function fail(json: boolean, code: string, message: string, human: () => void): void {
  if (json) emitJson(errorEnvelope(code, message));
  else human();
  process.exitCode = 1;
}

export function resolveOpenTarget(open?: string): OpenTarget | undefined {
  return open === 'vscode' || open === 'terminal' || open === 'none' ? open : undefined;
}

/** Map any error to a { code, message } for the JSON error envelope. */
export function envelopeFromError(
  err: unknown,
  fallbackCode: string,
): { code: string; message: string } {
  if (isKeyForgeError(err)) {
    const code = err.code === 'CLONE' ? 'CLONE_ERROR' : err.code;
    return { code, message: err.message };
  }
  return { code: fallbackCode, message: err instanceof Error ? err.message : String(err) };
}

export function renderStacks(stacks: DetectedStack[]): void {
  if (stacks.length === 0) {
    ui.warn('No known dependency files detected.');
    ui.dim('You may need to set this project up manually.');
    return;
  }
  for (const stack of stacks) {
    if (stack.autoRun) {
      ui.success(`${stack.label}  ${ui.label.dim('(' + stack.marker + ')')}`);
    } else {
      ui.info(`${ui.label.yellow('•')} ${stack.label}  ${ui.label.dim('(' + stack.marker + ')')}`);
      if (stack.note) ui.dim('  ' + stack.note);
    }
  }
}
