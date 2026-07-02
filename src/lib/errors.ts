/**
 * Typed error contract (contracts/service-contracts.md "Conventions").
 * All service methods reject with VaultNoteError so screens can map
 * error codes to the i18n strings in src/i18n/en.json ("errors.*").
 */

export type VaultNoteErrorCode =
  | 'STORAGE_FULL'
  | 'MODEL_MISSING'
  | 'MODEL_CORRUPT'
  | 'INFERENCE_FAILED'
  | 'FILE_CONFLICT'
  | 'VALIDATION'
  | 'CANCELLED';

export class VaultNoteError extends Error {
  readonly code: VaultNoteErrorCode;
  /** Whether the user can meaningfully retry or correct the action. */
  readonly recoverable: boolean;
  /** Underlying error, if any (never shown to the user directly). */
  readonly cause?: unknown;

  constructor(
    code: VaultNoteErrorCode,
    message: string,
    options?: { recoverable?: boolean; cause?: unknown }
  ) {
    super(message);
    this.name = 'VaultNoteError';
    this.code = code;
    this.recoverable = options?.recoverable ?? true;
    this.cause = options?.cause;
  }

  static is(error: unknown, code?: VaultNoteErrorCode): error is VaultNoteError {
    return (
      error instanceof VaultNoteError && (code === undefined || error.code === code)
    );
  }

  /** Wrap an unknown thrown value, preserving VaultNoteError instances. */
  static wrap(error: unknown, code: VaultNoteErrorCode, message: string): VaultNoteError {
    if (error instanceof VaultNoteError) return error;
    return new VaultNoteError(code, message, { cause: error });
  }
}
