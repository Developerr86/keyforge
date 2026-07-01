// The encrypted persistence layer — the most security-critical module.
//
// Storage:  ~/.config/keyforge/  (override with $KEYFORGE_CONFIG_DIR, used by tests)
//   vault.enc    AES-256-GCM ciphertext  ([iv 12][tag 16][ciphertext])
//   salt         random 16 bytes (NOT secret) used for PBKDF2
//   config.json  non-secret metadata (version + encryption mode) — never values
//
// Rules honoured here:
//  - Rule 1: zero imports from src/cli (presentation-agnostic).
//  - Security 4: only ever writes the encrypted form; never raw JSON.
//  - Security 5: file mode 0600 on creation (best-effort on Windows).
//  - Security 6/7: master password never stored/cached; crypto errors become
//    VaultLockError, never raw messages.

import {
  createCipheriv,
  createDecipheriv,
  pbkdf2Sync,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  UserDefinedType,
  VaultCategory,
  VaultEntry,
  VaultFile,
} from '../shared/types.js';
import { VaultError, VaultLockError } from '../shared/errors.js';

const ALGO = 'aes-256-gcm';
const PBKDF2_ITERATIONS = 100_000;
const KEY_LEN = 32; // 256-bit
const IV_LEN = 12;
const TAG_LEN = 16;

type EncryptionMode = 'password' | 'machine';

interface VaultConfig {
  version: 2;
  encryption: EncryptionMode;
}

/**
 * How a store operation unlocks the vault. The Phase 1–3 call sites pass a
 * master password (`string`) or `null` (machine-key fallback) exactly as before.
 * Phase 4's daemon, which derives the key ONCE at startup and holds it for its
 * lifetime, passes `{ derivedKey }` instead so it never re-runs PBKDF2 or
 * re-prompts. This is purely additive — `string | null` is still accepted.
 */
export type VaultUnlock = string | null | { derivedKey: Buffer };

function isDerivedKey(unlock: VaultUnlock | undefined): unlock is { derivedKey: Buffer } {
  return typeof unlock === 'object' && unlock !== null && 'derivedKey' in unlock;
}

// --- Paths ------------------------------------------------------------------

function baseDir(): string {
  const override = process.env.KEYFORGE_CONFIG_DIR;
  if (override && override.trim() !== '') return path.resolve(override);
  return path.join(os.homedir(), '.config', 'keyforge');
}

function paths() {
  const dir = baseDir();
  return {
    dir,
    vault: path.join(dir, 'vault.enc'),
    salt: path.join(dir, 'salt'),
    config: path.join(dir, 'config.json'),
  };
}

function ensureDir(): void {
  const { dir } = paths();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** chmod best-effort; Windows largely ignores POSIX modes (documented limit). */
function lockDown(file: string): void {
  try {
    chmodSync(file, 0o600);
  } catch {
    /* not supported on this platform — acceptable */
  }
}

// --- Config -----------------------------------------------------------------

function readConfig(): VaultConfig | null {
  const { config } = paths();
  if (!existsSync(config)) return null;
  try {
    const parsed = JSON.parse(readFileSync(config, 'utf8')) as VaultConfig;
    if (parsed.version !== 2) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeConfig(config: VaultConfig): void {
  writeFileSync(paths().config, JSON.stringify(config, null, 2), { mode: 0o600 });
  lockDown(paths().config);
}

// --- Key derivation ---------------------------------------------------------

function readOrCreateSalt(): Buffer {
  const { salt } = paths();
  if (existsSync(salt)) return readFileSync(salt);
  ensureDir();
  const bytes = randomBytes(16);
  writeFileSync(salt, bytes, { mode: 0o600 });
  lockDown(salt);
  return bytes;
}

/** Stable, non-secret machine fingerprint for the password-less fallback. */
function machineMaterial(): string {
  let username = 'user';
  try {
    username = os.userInfo().username;
  } catch {
    /* sandboxed environments may not expose userInfo */
  }
  return `${os.hostname()}::${username}::${os.platform()}::keyforge-machine-key`;
}

function deriveKey(mode: EncryptionMode, masterPassword: string | null | undefined): Buffer {
  const salt = readOrCreateSalt();
  const material =
    mode === 'password'
      ? (() => {
          if (masterPassword == null || masterPassword === '') {
            throw new VaultError('Master password required to unlock the vault.', 'VAULT_LOCK');
          }
          return masterPassword;
        })()
      : machineMaterial();
  return pbkdf2Sync(material, salt, PBKDF2_ITERATIONS, KEY_LEN, 'sha256');
}

/**
 * Derive the vault encryption key once, for callers that hold it across many
 * operations (the Phase 4 daemon). The mode follows the existing vault config
 * if present, else `password` when a password is given and `machine` otherwise
 * (the first-run case, where `initVault` will create the vault in that mode).
 *
 * Deriving the key does NOT prove it is correct — a wrong password yields a key
 * that fails to decrypt. Callers verify by attempting a read (which throws
 * {@link VaultLockError}) before trusting the key.
 */
export function deriveVaultKey(masterPassword: string | null): Buffer {
  const config = readConfig();
  const mode: EncryptionMode = config?.encryption ?? (masterPassword ? 'password' : 'machine');
  return deriveKey(mode, masterPassword);
}

// --- Encrypt / decrypt ------------------------------------------------------

function encrypt(plaintext: string, key: Buffer): Buffer {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]);
}

function decrypt(blob: Buffer, key: Buffer): string {
  if (blob.length < IV_LEN + TAG_LEN) {
    throw new VaultError('Vault file is corrupt or truncated.', 'VAULT_CORRUPT');
  }
  const iv = blob.subarray(0, IV_LEN);
  const tag = blob.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ct = blob.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

const EMPTY_VAULT: VaultFile = { version: 2, entries: [], userTypes: [] };

// --- Lifecycle --------------------------------------------------------------

/** Has the vault been set up on this machine? */
export function vaultExists(): boolean {
  const { config, vault } = paths();
  return existsSync(config) && existsSync(vault);
}

/** Is the vault protected by a master password (vs. machine-key fallback)? */
export function isMasterPasswordSet(): boolean {
  return readConfig()?.encryption === 'password';
}

/**
 * Create the vault on first use. Pass a master password to enable password
 * mode, or null to use the (less secure) machine-key fallback. No-op if a
 * vault already exists.
 */
export async function initVault(masterPassword: string | null): Promise<void> {
  if (vaultExists()) return;
  ensureDir();
  readOrCreateSalt();
  const mode: EncryptionMode = masterPassword ? 'password' : 'machine';
  const key = deriveKey(mode, masterPassword);
  const blob = encrypt(JSON.stringify(EMPTY_VAULT), key);
  writeFileSync(paths().vault, blob, { mode: 0o600 });
  lockDown(paths().vault);
  writeConfig({ version: 2, encryption: mode });
}

// --- Read / write the whole file -------------------------------------------

/**
 * Change the master password. Decrypts the vault using the old unlock token,
 * derives a new key from the new password, and re-encrypts. 
 * Returns the new derivedKey for callers (like the daemon) to hold.
 */
export async function changeMasterPassword(
  newPassword: string,
  oldMasterPassword?: VaultUnlock,
): Promise<{ derivedKey: Buffer }> {
  const file = await readVault(oldMasterPassword);
  
  // Enforce password mode for the new key
  const mode: EncryptionMode = 'password';
  const newKey = deriveKey(mode, newPassword);
  
  const blob = encrypt(JSON.stringify(file), newKey);
  writeFileSync(paths().vault, blob, { mode: 0o600 });
  lockDown(paths().vault);
  writeConfig({ version: 2, encryption: mode });
  
  return { derivedKey: newKey };
}

/**
 * Remove the master password completely, falling back to machine-key encryption.
 */
export async function disableMasterPassword(
  oldMasterPassword?: VaultUnlock,
): Promise<{ derivedKey: Buffer }> {
  const file = await readVault(oldMasterPassword);
  
  const mode: EncryptionMode = 'machine';
  const newKey = deriveKey(mode, null);
  
  const blob = encrypt(JSON.stringify(file), newKey);
  writeFileSync(paths().vault, blob, { mode: 0o600 });
  lockDown(paths().vault);
  writeConfig({ version: 2, encryption: mode });
  
  return { derivedKey: newKey };
}

/**
 * Reset the vault by securely deleting the vault, config, and salt files.
 */
export function resetVault(): void {
  const p = paths();
  if (existsSync(p.vault)) rmSync(p.vault);
  if (existsSync(p.config)) rmSync(p.config);
  if (existsSync(p.salt)) rmSync(p.salt);
}

async function readVault(masterPassword?: VaultUnlock): Promise<VaultFile> {
  const config = readConfig();
  const { vault } = paths();
  if (!config || !existsSync(vault)) return { ...EMPTY_VAULT };
  const key = isDerivedKey(masterPassword)
    ? masterPassword.derivedKey
    : deriveKey(config.encryption, masterPassword);
  let json: string;
  try {
    json = decrypt(readFileSync(vault), key);
  } catch (err) {
    // Wrong password / tampered file → uniform lock error, never raw crypto text.
    if (err instanceof VaultError) throw err;
    throw new VaultLockError();
  }
  try {
    const parsed = JSON.parse(json) as VaultFile;
    return {
      version: 2,
      entries: parsed.entries ?? [],
      userTypes: parsed.userTypes ?? [],
    };
  } catch {
    throw new VaultError('Vault decrypted but its contents are unreadable.', 'VAULT_CORRUPT');
  }
}

async function writeVault(file: VaultFile, masterPassword?: VaultUnlock): Promise<void> {
  const config = readConfig();
  if (!config) {
    throw new VaultError('Vault is not initialized. Call initVault() first.', 'VAULT_NOT_FOUND');
  }
  const key = isDerivedKey(masterPassword)
    ? masterPassword.derivedKey
    : deriveKey(config.encryption, masterPassword);
  const blob = encrypt(JSON.stringify(file), key);
  writeFileSync(paths().vault, blob, { mode: 0o600 });
  lockDown(paths().vault);
}

// --- Entry operations -------------------------------------------------------

export async function vaultAdd(
  entry: Omit<VaultEntry, 'id' | 'addedAt'>,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry> {
  const file = await readVault(masterPassword);
  const existingOfType = file.entries.filter((e) => e.type === entry.type);
  const hasDefault = existingOfType.some((e) => e.isDefault);

  const created: VaultEntry = {
    ...entry,
    id: randomUUID(),
    addedAt: new Date().toISOString(),
    // First entry of a type is the default; an explicit isDefault clears others.
    isDefault: entry.isDefault || !hasDefault,
  };

  if (created.isDefault) {
    for (const e of existingOfType) e.isDefault = false;
  }

  file.entries.push(created);
  await writeVault(file, masterPassword);
  return created;
}

export async function vaultGet(
  id: string,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry | null> {
  const file = await readVault(masterPassword);
  return file.entries.find((e) => e.id === id) ?? null;
}

export async function vaultGetByEnvName(
  envVarName: string,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry[]> {
  const file = await readVault(masterPassword);
  const target = envVarName.toUpperCase();
  return file.entries.filter((e) => e.envVarName.toUpperCase() === target);
}

export async function vaultGetByType(
  type: string,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry[]> {
  const file = await readVault(masterPassword);
  return file.entries.filter((e) => e.type === type).sort(byAddedAt);
}

export async function vaultList(
  category?: VaultCategory,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry[]> {
  const file = await readVault(masterPassword);
  const list = category ? file.entries.filter((e) => e.category === category) : file.entries;
  return [...list].sort(byAddedAt);
}

export async function vaultUpdate(
  id: string,
  patch: Partial<VaultEntry>,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry> {
  const file = await readVault(masterPassword);
  const entry = file.entries.find((e) => e.id === id);
  if (!entry) throw new VaultError(`No vault entry with id ${id}.`, 'VAULT_NOT_FOUND');
  // id and addedAt are immutable.
  const { id: _ignoreId, addedAt: _ignoreAddedAt, ...safe } = patch;
  Object.assign(entry, safe);
  await writeVault(file, masterPassword);
  return entry;
}

export async function vaultDelete(id: string, masterPassword?: VaultUnlock): Promise<void> {
  const file = await readVault(masterPassword);
  const idx = file.entries.findIndex((e) => e.id === id);
  if (idx === -1) throw new VaultError(`No vault entry with id ${id}.`, 'VAULT_NOT_FOUND');
  const [removed] = file.entries.splice(idx, 1);
  // If we removed the default, promote the most-recent remaining entry of the type.
  if (removed?.isDefault) {
    const siblings = file.entries.filter((e) => e.type === removed.type).sort(byAddedAt);
    const promote = siblings[siblings.length - 1];
    if (promote) promote.isDefault = true;
  }
  await writeVault(file, masterPassword);
}

export async function vaultSetDefault(
  type: string,
  id: string,
  masterPassword?: VaultUnlock,
): Promise<void> {
  const file = await readVault(masterPassword);
  const target = file.entries.find((e) => e.id === id && e.type === type);
  if (!target) throw new VaultError(`No ${type} entry with id ${id}.`, 'VAULT_NOT_FOUND');
  for (const e of file.entries) {
    if (e.type === type) e.isDefault = e.id === id;
  }
  await writeVault(file, masterPassword);
}

export async function vaultGetDefault(
  type: string,
  masterPassword?: VaultUnlock,
): Promise<VaultEntry | null> {
  const entries = await vaultGetByType(type, masterPassword);
  return entries.find((e) => e.isDefault) ?? null;
}

// --- User-defined types -----------------------------------------------------

export async function getUserTypes(masterPassword?: VaultUnlock): Promise<UserDefinedType[]> {
  const file = await readVault(masterPassword);
  return file.userTypes;
}

export async function addUserType(
  type: Omit<UserDefinedType, 'id' | 'createdAt'>,
  masterPassword?: VaultUnlock,
): Promise<UserDefinedType> {
  const file = await readVault(masterPassword);
  const existing = file.userTypes.find(
    (t) => t.name === type.name && t.category === type.category,
  );
  if (existing) return existing;
  const created: UserDefinedType = {
    ...type,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
  };
  file.userTypes.push(created);
  await writeVault(file, masterPassword);
  return created;
}

// --- helpers ----------------------------------------------------------------

function byAddedAt(a: VaultEntry, b: VaultEntry): number {
  return a.addedAt.localeCompare(b.addedAt);
}
