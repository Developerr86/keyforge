// Typed, human-readable error classes. Every error thrown by the Core Engine
// must be one of these so the CLI can render a clean message (Rule 11).

export class KeyForgeError extends Error {
  /**
   * Stable, programmatic error code for future GUI handling (Rule 10).
   * Base errors use 'KEYFORGE'; subclasses override.
   */
  readonly code: string = 'KEYFORGE';

  constructor(message: string) {
    super(message);
    this.name = 'KeyForgeError';
  }
}

/** Raised when cloning fails (bad URL, network, auth, dirty destination). */
export class CloneError extends KeyForgeError {
  override readonly code = 'CLONE';

  constructor(message: string) {
    super(message);
    this.name = 'CloneError';
  }
}

/** Raised when an install command fails or its tool is missing. */
export class InstallError extends KeyForgeError {
  override readonly code = 'INSTALL';

  constructor(message: string) {
    super(message);
    this.name = 'InstallError';
  }
}

/**
 * Raised for any vault failure that isn't specifically a wrong password —
 * e.g. a corrupt vault file, an unreadable salt, or a missing entry.
 */
export class VaultError extends KeyForgeError {
  override readonly code: string;

  constructor(message: string, code = 'VAULT') {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

/**
 * Raised specifically when the vault cannot be decrypted — almost always a
 * wrong master password. Never carries any partial/plaintext vault data.
 */
export class VaultLockError extends VaultError {
  override readonly code = 'VAULT_LOCK';

  constructor(message = 'Wrong master password.') {
    super(message);
    this.name = 'VaultLockError';
  }
}

/** Raised when a provider key validation cannot be performed (not a bad key). */
export class ValidationError extends KeyForgeError {
  override readonly code = 'VALIDATION';

  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

/** Type guard for our own errors vs. unexpected ones. */
export function isKeyForgeError(err: unknown): err is KeyForgeError {
  return err instanceof KeyForgeError;
}
