/** Raised when required configuration is missing or invalid. */
export class ABMConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ABMConfigError';
  }
}

/** Raised by tool handlers for invalid input that the zod schema cannot express. */
export class ToolValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolValidationError';
  }
}

/** Raised for non-success responses from Apple (or the token endpoint). */
export class ABMAPIError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ABMAPIError';
  }
}

/** Message of a caught value, whatever was thrown. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
