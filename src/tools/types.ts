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

interface ToolBase<A> {
  name: string;
  description: string;
  /** OAuth scopes (ABM_SCOPE values) under which the tool exists. */
  scopes: string[];
  /** Must be a plain z.object (registerTools reads its shape for strict arguments). */
  inputSchema: z.ZodType<A>;
}

/** Always registered; `handler` does the work. */
export interface ReadToolDef<A = unknown> extends ToolBase<A> {
  kind: 'read';
  handler(args: A, client: ABMClient): Promise<unknown>;
}

/** Needs ABM_ALLOW_WRITES. `handler` overrides the plain request built by `buildRequest`. */
export interface WriteToolDef<A = unknown> extends ToolBase<A> {
  kind: 'write';
  /** Pure request builder (used by dry_run and execution). */
  buildRequest(args: A): RequestSpec;
  handler?(args: A, client: ABMClient): Promise<unknown>;
  isDestructive?: undefined;
  describeEffect?: undefined;
}

/** A write whose arguments decide whether it is destructive (needs confirm then). */
export interface MixedToolDef<A = unknown> extends ToolBase<A> {
  kind: 'write';
  buildRequest(args: A): RequestSpec;
  handler?(args: A, client: ABMClient): Promise<unknown>;
  /** True when these args make the call destructive. */
  isDestructive(args: A): boolean;
  /** Human text for the confirmation_required error. */
  describeEffect(args: A): string;
}

/** Needs ABM_ALLOW_WRITES and ABM_ALLOW_DESTRUCTIVE, and always requires confirm. */
export interface DestructiveToolDef<A = unknown> extends ToolBase<A> {
  kind: 'destructive';
  buildRequest(args: A): RequestSpec;
  handler?(args: A, client: ABMClient): Promise<unknown>;
  isDestructive?: undefined;
  /** Human text for the confirmation_required error. */
  describeEffect(args: A): string;
}

/**
 * Declarative tool definition. `dry_run` and `confirm` are added to the public
 * input schema by registerTools; they are never passed to these callbacks.
 * Methods (not properties) so ToolDef<Specific> is assignable to ToolDef.
 */
export type ToolDef<A = unknown> =
  ReadToolDef<A> | WriteToolDef<A> | MixedToolDef<A> | DestructiveToolDef<A>;

/** Tools that build a request (everything except reads). */
export type RequestToolDef<A = unknown> = Exclude<ToolDef<A>, ReadToolDef<A>>;
