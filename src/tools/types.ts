import type { z } from 'zod';
import type { ABMClient, HttpMethod, QueryValue } from '../client.js';

export type ToolKind = 'read' | 'write' | 'destructive';

/** One HTTP request a write tool will send; also what dry_run previews. */
export interface RequestSpec {
  method: HttpMethod;
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
}

/**
 * Declarative tool definition. `dry_run` and `confirm` are added to the public
 * input schema by registerTools; they are never passed to these callbacks.
 * Methods (not properties) so ToolDef<Specific> is assignable to ToolDef.
 */
export interface ToolDef<A = unknown> {
  name: string;
  description: string;
  /**
   * read: always registered. write: needs ABM_ALLOW_WRITES. destructive: needs
   * ABM_ALLOW_DESTRUCTIVE as well and always requires confirm.
   */
  kind: ToolKind;
  /** OAuth scopes (ABM_SCOPE values) under which the tool exists. */
  scopes: string[];
  inputSchema: z.ZodType<A>;
  /** Mixed tools (kind 'write'): true when these args make the call destructive. */
  isDestructive?(args: A): boolean;
  /** Human text for the confirmation_required error. */
  describeEffect?(args: A): string;
  /** Pure request builder; required for writes (used by dry_run and execution). */
  buildRequest?(args: A): RequestSpec;
  /** Custom execution; reads must have one, writes default to buildRequest. */
  handler?(args: A, client: ABMClient): Promise<unknown>;
}
