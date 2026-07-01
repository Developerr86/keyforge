// The vault daemon's socket server (Phase 4 §5).
//
// A long-lived process holds the vault's derived key in memory and serves vault
// operations over a LOCAL socket (a Unix domain socket on macOS/Linux, a named
// pipe on Windows). The GUI prefers it over re-running the stateless CLI so the
// vault is unlocked exactly once per app launch.
//
// Rules honoured here:
//  - Rule 1: zero imports from src/cli — this is vault logic, not presentation.
//  - Rule 2: every op delegates to the existing store/match/classify/validate
//    functions. The ONLY thing this module adds is holding the derived key
//    across calls instead of re-deriving it (and re-prompting) every time.
//  - Security 3: the socket is local-only; never a TCP port, never network-bound.
//    Unix sockets are chmod 0600; Windows named pipes live in the local pipe
//    namespace (not network-reachable).
//  - Security 4: only `vault.show` returns a decrypted value; list/get/match
//    views never carry secret material except matchEnvVars' resolved value,
//    which the GUI hands straight to `kf write-env` (§6).

import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { existsSync, unlinkSync, chmodSync } from 'node:fs';
import { readProjectEnvFiles } from '../core/envFiles.js';
import { classifyVar } from './classify.js';
import { matchEnvVars } from './match.js';
import { validateKey, canValidate } from './validate.js';
import * as store from './store.js';
import type { VaultUnlock } from './store.js';
import { KeyForgeError, VaultError, isKeyForgeError } from '../shared/errors.js';
import type {
  DaemonEntryView,
  DaemonMatchView,
  DaemonRequest,
  DaemonResponse,
  VaultCategory,
  VaultEntry,
} from '../shared/types.js';

// --- Socket path resolution -------------------------------------------------

/**
 * Default socket/pipe path. On Windows a named pipe (`\\.\pipe\keyforge-daemon`);
 * elsewhere a Unix socket inside the config dir (so $KEYFORGE_CONFIG_DIR isolates
 * it in tests, matching the rest of the vault).
 */
export function defaultSocketPath(): string {
  if (process.platform === 'win32') return '\\\\.\\pipe\\keyforge-daemon';
  const override = process.env.KEYFORGE_CONFIG_DIR;
  const dir = override && override.trim() !== ''
    ? path.resolve(override)
    : path.join(os.homedir(), '.config', 'keyforge');
  return path.join(dir, 'daemon.sock');
}

// --- Entry → over-the-wire views (never leak the value, except where noted) --

function toEntryView(e: VaultEntry): DaemonEntryView {
  return {
    id: e.id,
    category: e.category,
    type: e.type,
    name: e.name,
    envVarName: e.envVarName,
    provider: e.provider,
    isDefault: e.isDefault,
    isMachineLocal: e.isMachineLocal,
    addedAt: e.addedAt,
    lastValidated: e.lastValidated,
    isValid: e.isValid,
    tags: e.tags,
  };
}

// --- Payload validation helpers ---------------------------------------------

function asObject(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null) {
    throw new KeyForgeError('Request payload must be an object.');
  }
  return payload as Record<string, unknown>;
}

function requireString(payload: Record<string, unknown>, field: string): string {
  const v = payload[field];
  if (typeof v !== 'string' || v === '') {
    throw new KeyForgeError(`Request payload requires a non-empty "${field}".`);
  }
  return v;
}

function requireStringArray(payload: Record<string, unknown>, field: string): string[] {
  const v = payload[field];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
    throw new KeyForgeError(`Request payload requires "${field}" as a string array.`);
  }
  return v as string[];
}

// --- The op dispatcher (pure-ish: takes the unlock, returns a result) --------

/**
 * Execute a single daemon request and return its result payload. `unlock` is the
 * pre-derived key the daemon holds. Throws on bad input or a vault failure; the
 * socket layer ({@link startDaemonServer}) wraps the throw into an error response.
 *
 * Exposed separately from the socket so tests can exercise every op without a
 * live connection.
 */
export async function dispatch(req: DaemonRequest, unlock: VaultUnlock): Promise<unknown> {
  switch (req.op) {
    case 'vault.list': {
      const p = req.payload == null ? {} : asObject(req.payload);
      const category = p.category as VaultCategory | undefined;
      const entries = await store.vaultList(category, unlock);
      return entries.map(toEntryView);
    }
    case 'vault.get': {
      const p = asObject(req.payload);
      const entry = await store.vaultGet(requireString(p, 'id'), unlock);
      return entry ? toEntryView(entry) : null;
    }
    case 'vault.show': {
      const p = asObject(req.payload);
      const entry = await store.vaultGet(requireString(p, 'id'), unlock);
      if (!entry) throw new VaultError('No vault entry with that id.', 'VAULT_NOT_FOUND');
      return { value: entry.value };
    }
    case 'vault.add': {
      const entry = await store.vaultAdd(
        asObject(req.payload) as unknown as Omit<VaultEntry, 'id' | 'addedAt'>,
        unlock,
      );
      return toEntryView(entry);
    }
    case 'vault.update': {
      const p = asObject(req.payload);
      const patch = (p.patch ?? {}) as Partial<VaultEntry>;
      const entry = await store.vaultUpdate(requireString(p, 'id'), patch, unlock);
      return toEntryView(entry);
    }
    case 'vault.delete': {
      const p = asObject(req.payload);
      const id = requireString(p, 'id');
      await store.vaultDelete(id, unlock);
      return { id };
    }
    case 'vault.setDefault': {
      const p = asObject(req.payload);
      const type = requireString(p, 'type');
      const id = requireString(p, 'id');
      await store.vaultSetDefault(type, id, unlock);
      return { type, id };
    }
    case 'vault.matchEnvVars': {
      const p = asObject(req.payload);
      const names = requireStringArray(p, 'envVarNames');
      const matches = await matchEnvVars(names, unlock);
      const views: DaemonMatchView[] = matches.map((m) => ({
        envVarName: m.envVarName,
        matched: m.matched,
        matchType: m.matchType,
        ambiguous: m.ambiguous,
        entry: m.entry ? toEntryView(m.entry) : null,
        value: m.entry ? m.entry.value : null,
      }));
      return views;
    }
    case 'vault.validateKey': {
      const p = asObject(req.payload);
      const id = requireString(p, 'id');
      const entry = await store.vaultGet(id, unlock);
      if (!entry) throw new VaultError('No vault entry with that id.', 'VAULT_NOT_FOUND');
      if (!canValidate(entry.provider)) {
        throw new VaultError(`No validator for provider "${entry.provider ?? 'unknown'}".`, 'VALIDATION');
      }
      const result = await validateKey(entry.provider!, entry.value);
      // Persist the outcome on the entry, just as `kf keys check` does.
      await store.vaultUpdate(
        id,
        { isValid: result.isValid, lastValidated: result.checkedAt },
        unlock,
      );
      return result;
    }
    case 'vault.classify': {
      const p = asObject(req.payload);
      const name = typeof p.name === 'string' ? p.name : '';
      const value = typeof p.value === 'string' ? p.value : '';
      return classifyVar(name, value);
    }
    case 'vault.scanEnv': {
      const p = asObject(req.payload);
      const dir = requireString(p, 'dir');
      const scan = readProjectEnvFiles(dir);
      
      const classified = [];
      for (const v of scan.vars) {
        const cls = classifyVar(v.name, v.value);
        const existing = await store.vaultGetByEnvName(v.name, unlock);
        classified.push({
          name: v.name,
          value: v.value,
          category: cls.category,
          type: cls.type,
          confidence: cls.confidence,
          isSecret: cls.isSecret,
          isMachineLocal: cls.isMachineLocal,
          alreadyInVault: existing.length > 0,
        });
      }
      return { scannedFiles: scan.files, classified };
    }
    case 'vault.changeMasterPassword': {
      const p = asObject(req.payload);
      const newPassword = requireString(p, 'newPassword');
      const result = await store.changeMasterPassword(newPassword, unlock);
      if (typeof unlock === 'object' && unlock !== null && 'derivedKey' in unlock) {
        unlock.derivedKey = result.derivedKey;
      }
      return { success: true };
    }
    case 'vault.disableMasterPassword': {
      const result = await store.disableMasterPassword(unlock);
      if (typeof unlock === 'object' && unlock !== null && 'derivedKey' in unlock) {
        unlock.derivedKey = result.derivedKey;
      }
      return { success: true };
    }
    case 'shutdown':
      return { stopped: true };
    default:
      throw new KeyForgeError(`Unknown daemon op: ${String((req as DaemonRequest).op)}`);
  }
}

function toResponse(id: string, ok: true, result: unknown): DaemonResponse;
function toResponse(id: string, ok: false, err: unknown): DaemonResponse;
function toResponse(id: string, ok: boolean, payload: unknown): DaemonResponse {
  if (ok) return { id, ok: true, result: payload };
  const code = isKeyForgeError(payload) ? payload.code : 'DAEMON_ERROR';
  const message = payload instanceof Error ? payload.message : String(payload);
  return { id, ok: false, error: { code, message } };
}

// --- The socket server ------------------------------------------------------

export interface DaemonServerHandle {
  socketPath: string;
  /** Resolves once the server has stopped listening. */
  close(): Promise<void>;
}

export interface StartDaemonOptions {
  /** The key derived once at startup; held for the server's lifetime. */
  derivedKey: Buffer;
  /** Socket/pipe path. Defaults to {@link defaultSocketPath}. */
  socketPath?: string;
  /** Called after a `shutdown` request is served (so the CLI can exit). */
  onShutdown?: () => void;
}

/**
 * Start the daemon's socket server. Each connection speaks newline-delimited
 * JSON: one {@link DaemonRequest} per line, one {@link DaemonResponse} per line.
 * Resolves once the server is listening.
 */
export function startDaemonServer(opts: StartDaemonOptions): Promise<DaemonServerHandle> {
  const socketPath = opts.socketPath ?? defaultSocketPath();
  const unlock: VaultUnlock = { derivedKey: opts.derivedKey };

  // A stale Unix socket file from a crashed previous run blocks listen(); clear it.
  if (process.platform !== 'win32' && existsSync(socketPath)) {
    try {
      unlinkSync(socketPath);
    } catch {
      /* best-effort */
    }
  }

  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.setEncoding('utf8');
      let buffer = '';

      socket.on('data', (chunk: string) => {
        buffer += chunk;
        let nl: number;
        // Process every complete line; keep any trailing partial in the buffer.
        while ((nl = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nl).replace(/\r$/, '');
          buffer = buffer.slice(nl + 1);
          if (line.trim() === '') continue;
          void handleLine(line);
        }
      });

      socket.on('error', () => {
        /* client vanished mid-write — nothing actionable, never crash the daemon */
      });

      async function handleLine(line: string): Promise<void> {
        let req: DaemonRequest;
        try {
          req = JSON.parse(line) as DaemonRequest;
        } catch {
          writeLine(socket, { id: 'unknown', ok: false, error: { code: 'BAD_REQUEST', message: 'Malformed JSON request.' } });
          return;
        }
        const id = typeof req.id === 'string' ? req.id : 'unknown';
        try {
          const result = await dispatch(req, unlock);
          writeLine(socket, toResponse(id, true, result));
          if (req.op === 'shutdown') {
            socket.end();
            await close();
            opts.onShutdown?.();
          }
        } catch (err) {
          writeLine(socket, toResponse(id, false, err));
        }
      }
    });

    let closing: Promise<void> | null = null;
    function close(): Promise<void> {
      if (closing) return closing;
      closing = new Promise((res) => {
        server.close(() => {
          if (process.platform !== 'win32' && existsSync(socketPath)) {
            try {
              unlinkSync(socketPath);
            } catch {
              /* best-effort */
            }
          }
          res();
        });
        // Drop any lingering keep-alive connections so close() actually fires.
        server.unref();
      });
      return closing;
    }

    server.on('error', reject);
    server.listen(socketPath, () => {
      server.off('error', reject);
      // Restrict the Unix socket to the current user (Security 3). Windows named
      // pipes aren't chmod-able and aren't network-reachable; their default ACL
      // is the documented best-effort, mirroring store.ts's 0600 handling.
      if (process.platform !== 'win32') {
        try {
          chmodSync(socketPath, 0o600);
        } catch {
          /* best-effort */
        }
      }
      server.on('error', () => {
        /* post-listen transport errors must never crash the daemon */
      });
      resolve({ socketPath, close });
    });
  });
}

function writeLine(socket: net.Socket, response: DaemonResponse): void {
  if (socket.writable) socket.write(JSON.stringify(response) + '\n');
}
