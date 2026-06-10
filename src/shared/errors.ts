// Typed, human-readable error classes. Every error thrown by the Core Engine
// must be one of these so the CLI can render a clean message (Rule 11).

export class KeyForgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeyForgeError';
  }
}

/** Raised when cloning fails (bad URL, network, auth, dirty destination). */
export class CloneError extends KeyForgeError {
  constructor(message: string) {
    super(message);
    this.name = 'CloneError';
  }
}

/** Raised when an install command fails or its tool is missing. */
export class InstallError extends KeyForgeError {
  constructor(message: string) {
    super(message);
    this.name = 'InstallError';
  }
}

/** Type guard for our own errors vs. unexpected ones. */
export function isKeyForgeError(err: unknown): err is KeyForgeError {
  return err instanceof KeyForgeError;
}
