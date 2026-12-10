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
