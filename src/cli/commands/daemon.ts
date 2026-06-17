// `kf daemon` — start the long-lived vault daemon (Phase 4 §5).
//
// Lifecycle:
//   1. Read EXACTLY ONE line from stdin: the master password (empty line = the
//      machine-key fallback). Never an argv argument, never logged (Security 1/5).
//   2. Create the vault on first run, or derive + verify the key for an existing
//      one. A wrong password prints one error line and exits 1 WITHOUT listening.
//   3. On success, print one handshake line `{ok:true,socket,pid}` and start the
//      socket server, holding the derived key for the process lifetime.
//   4. Shut down on a `{"op":"shutdown"}` request, or when stdin closes after the
//      handshake (the parent GUI process exited).
//
// This command writes NOTHING to stdout except the single JSON handshake line,
// so a parent can read it deterministically.

import * as store from '../../vault/store.js';
import { startDaemonServer, defaultSocketPath, type DaemonServerHandle } from '../../vault/daemonServer.js';
import { isKeyForgeError } from '../../shared/errors.js';

export interface DaemonCommandOptions {
  socket?: string;
}

/** Emit a single JSON line to stdout (the only thing this command prints). */
function emit(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

/**
 * Read the first line from stdin. Resolves with the password (newline trimmed)
 * and whether stdin had already ended by then (piped input, e.g. for testing).
 */
function readPasswordLine(): Promise<{ password: string; endedDuringRead: boolean }> {
  return new Promise((resolve) => {
    let buf = '';
    let done = false;
    const finish = (endedDuringRead: boolean): void => {
      if (done) return;
      done = true;
      process.stdin.off('data', onData);
      process.stdin.off('end', onEnd);
      const nl = buf.indexOf('\n');
      const line = nl === -1 ? buf : buf.slice(0, nl);
      resolve({ password: line.replace(/\r$/, ''), endedDuringRead });
    };
    const onData = (chunk: Buffer): void => {
      buf += chunk.toString('utf8');
      if (buf.indexOf('\n') !== -1) finish(false);
    };
    const onEnd = (): void => finish(true);
    process.stdin.on('data', onData);
    process.stdin.on('end', onEnd);
    process.stdin.resume();
  });
}

export async function runDaemonCommand(options: DaemonCommandOptions): Promise<void> {
  const socketPath = options.socket && options.socket.trim() !== '' ? options.socket : defaultSocketPath();

  const { password, endedDuringRead } = await readPasswordLine();
  // An empty line means "use the machine-key fallback" (the GUI's skip option).
  const masterPassword: string | null = password === '' ? null : password;

  // 1. Create the vault on first run (this password becomes its master password).
  try {
    if (!store.vaultExists()) {
      await store.initVault(masterPassword);
    }
  } catch (err) {
    emit({ ok: false, error: errorOf(err, 'VAULT') });
    process.exitCode = 1;
    return;
  }

  // 2. Derive the key and verify it by attempting a read.
  let derivedKey: Buffer;
  try {
    derivedKey = store.deriveVaultKey(masterPassword);
    await store.vaultList(undefined, { derivedKey }); // throws VaultLockError on a wrong password
  } catch (err) {
    emit({ ok: false, error: errorOf(err, 'VAULT_LOCK') });
    process.exitCode = 1;
    return;
  }

  // 3. Start listening, then announce.
  let handle: DaemonServerHandle;
  try {
    handle = await startDaemonServer({
      derivedKey,
      socketPath,
      onShutdown: () => process.exit(0),
    });
  } catch (err) {
    emit({ ok: false, error: errorOf(err, 'DAEMON_ERROR') });
    process.exitCode = 1;
    return;
  }

  emit({ ok: true, socket: handle.socketPath, pid: process.pid });

  // 4. Shut down when the parent process exits (stdin closes). Skipped when stdin
  //    was already closed during the password read (piped input for testing),
  //    so the daemon can still be queried and stopped via the `shutdown` op.
  if (!endedDuringRead) {
    const shutdown = (): void => {
      void handle.close().finally(() => process.exit(0));
    };
    process.stdin.on('close', shutdown);
    process.stdin.on('end', shutdown);
  }
}

function errorOf(err: unknown, fallbackCode: string): { code: string; message: string } {
  if (isKeyForgeError(err)) return { code: err.code, message: err.message };
  return { code: fallbackCode, message: err instanceof Error ? err.message : String(err) };
}
