// `kf write-env --json` — write a project's `.env` from a resolved name→value
// map supplied on STDIN (Phase 4 §6).
//
// This is the GUI's final clone-flow step: after `kf clone --no-vault-match`
// returns the required var names and the daemon resolves them, the GUI hands the
// finished name→value list here to write `.env` + protect `.gitignore`. It is a
// thin wrapper over the existing core/envWriter.ts — no new Core Engine logic.
//
// Security (Rule 6 / Phase 2): values arrive ONLY on stdin, NEVER as argv. A
// positional argument is rejected the same way `kf add` rejects a leaked value.

import path from 'node:path';
import { writeEnv } from '../../core/envWriter.js';
import { MissingInputError } from '../../shared/errors.js';
import type { ResolvedEnvVar } from '../../shared/types.js';
import { emitJson } from '../ui/output.js';
import { errorEnvelope } from '../jsonView.js';

export interface WriteEnvPayload {
  projectDir: string;
  vars: { name: string; value: string }[];
}

/** Parse + validate the stdin payload. Throws {@link MissingInputError} on bad input. */
export function parseWriteEnvPayload(raw: string): WriteEnvPayload {
  if (raw.trim() === '') {
    throw new MissingInputError('write-env expects a JSON payload on stdin.');
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new MissingInputError('write-env payload is not valid JSON.');
  }
  if (typeof data !== 'object' || data === null) {
    throw new MissingInputError('write-env payload must be a JSON object.');
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj.projectDir !== 'string' || obj.projectDir.trim() === '') {
    throw new MissingInputError('write-env payload requires a non-empty "projectDir".');
  }
  if (!Array.isArray(obj.vars)) {
    throw new MissingInputError('write-env payload requires "vars" as an array.');
  }
  const vars = obj.vars.map((v, i) => {
    if (typeof v !== 'object' || v === null) {
      throw new MissingInputError(`write-env vars[${i}] must be an object.`);
    }
    const vo = v as Record<string, unknown>;
    if (typeof vo.name !== 'string' || vo.name === '') {
      throw new MissingInputError(`write-env vars[${i}].name must be a non-empty string.`);
    }
    if (typeof vo.value !== 'string') {
      throw new MissingInputError(`write-env vars[${i}].value must be a string.`);
    }
    return { name: vo.name, value: vo.value };
  });
  return { projectDir: obj.projectDir, vars };
}

async function readAllStdin(): Promise<string> {
  if (process.stdin.isTTY) return ''; // no piped payload
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Entry point for `kf write-env`. `args` is the (always-empty) positional list;
 * any value present means someone tried to pass data via argv — rejected.
 */
export async function runWriteEnvCommand(args: string[] = []): Promise<void> {
  if (args.length > 0) {
    emitJson(
      errorEnvelope(
        'INVALID_INPUT',
        'write-env takes its payload on stdin, never as arguments (values must not appear in argv).',
      ),
    );
    process.exitCode = 1;
    return;
  }

  let payload: WriteEnvPayload;
  try {
    payload = parseWriteEnvPayload(await readAllStdin());
  } catch (err) {
    const code = err instanceof MissingInputError ? err.code : 'INVALID_INPUT';
    emitJson(errorEnvelope(code, err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
    return;
  }

  const resolved: ResolvedEnvVar[] = payload.vars.map((v) => ({
    name: v.name,
    value: v.value,
    source: 'user-input',
  }));

  const result = await writeEnv(path.resolve(payload.projectDir), resolved);
  emitJson({
    ok: true,
    command: 'write-env',
    written: result.written,
    skipped: result.skipped,
    envPath: result.envPath,
    gitignoreUpdated: result.gitignoreUpdated,
  });
}
