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
