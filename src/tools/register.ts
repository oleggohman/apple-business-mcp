import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ABMClient } from '../client.js';
import { ABMConfigError, type RuntimeOptions } from '../config.js';
import { ABMAPIError, ToolValidationError } from '../errors.js';
import { redact } from '../redact.js';
import type { DestructiveToolDef, MixedToolDef, RequestToolDef, ToolDef } from './types.js';

export type ClientFactory = () => ABMClient;

interface ErrorBody {
  error:
    | 'configuration_error'
    | 'api_error'
    | 'validation_error'
    | 'confirmation_required'
    | 'destructive_disabled';
  message: string;
  status_code?: number;
  details?: unknown;
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function ok(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function fail(body: ErrorBody): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(body) }], isError: true };
}

function mapError(e: unknown): ToolResult {
  if (e instanceof ABMConfigError)
    return fail({ error: 'configuration_error', message: e.message });
  if (e instanceof ToolValidationError)
    return fail({ error: 'validation_error', message: e.message });
  if (e instanceof ABMAPIError) {
    const body: ErrorBody = { error: 'api_error', message: e.message, status_code: e.statusCode };
    if (e.details !== undefined) body.details = e.details;
    return fail(body);
  }
  return fail({ error: 'api_error', message: e instanceof Error ? e.message : String(e) });
}

function isEnabled(def: ToolDef, options: RuntimeOptions): boolean {
  if (!def.scopes.includes(options.scope)) return false;
  if (def.kind === 'read') return true;
  if (!options.allowWrites) return false;
  return def.kind === 'write' || options.allowDestructive;
}

/** Tools that expose the `confirm` argument. */
function hasConfirm(def: ToolDef): boolean {
  return def.kind === 'destructive' || (def.kind === 'write' && def.isDestructive !== undefined);
}

function publicSchema(def: ToolDef) {
  const schema = z.toJSONSchema(def.inputSchema, { io: 'input' }) as Record<string, unknown>;
  delete schema.$schema;
  const properties = { ...((schema.properties as Record<string, unknown> | undefined) ?? {}) };
  if (def.kind !== 'read') {
    properties.dry_run = {
      type: 'boolean',
      default: false,
      description: 'Preview the request (secrets redacted) without calling Apple.',
    };
  }
  if (hasConfirm(def)) {
    properties.confirm = {
      type: 'boolean',
      default: false,
      description: 'Must be true to run a destructive operation.',
    };
  }
  return { ...schema, type: 'object' as const, properties, additionalProperties: false };
}

/** Argument names of the def's own schema; fails closed when it is not a z.object. */
function schemaKeys(def: ToolDef): string[] {
  const shape = (def.inputSchema as { shape?: unknown }).shape;
  if (shape === null || typeof shape !== 'object') {
    throw new Error(`Tool ${def.name}: inputSchema must be a z.object`);
  }
  return Object.keys(shape);
}

/**
 * Checks what zod would silently accept: dry_run/confirm must be real booleans
 * and no unknown argument may be dropped (a misspelt dry_run must not execute).
 */
function argumentProblems(def: ToolDef, raw: Record<string, unknown>): string[] {
  const flags = [
    ...(def.kind === 'read' ? [] : ['dry_run']),
    ...(hasConfirm(def) ? ['confirm'] : []),
  ];
  const known = [...schemaKeys(def), ...flags];
  const problems = flags
    .filter((flag) => raw[flag] !== undefined && typeof raw[flag] !== 'boolean')
    .map((flag) => `${flag}: must be a boolean`);
  const unknown = Object.keys(raw).filter((key) => !known.includes(key));
  if (unknown.length > 0) {
    problems.push(`Unknown argument(s): ${unknown.join(', ')}. Allowed: ${known.join(', ')}`);
  }
  return problems;
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}

/**
 * Registers the tool defs that the flags and scope allow. Bypasses McpServer's own
 * argument validation so every failure uses the single JSON error format.
 */
export function registerTools(
  server: McpServer,
  defs: ToolDef[],
  options: RuntimeOptions,
  clientFactory: ClientFactory,
): void {
  const enabled = new Map(defs.filter((d) => isEnabled(d, options)).map((d) => [d.name, d]));
  const lowLevel = server.server;
  lowLevel.registerCapabilities({ tools: { listChanged: false } });

  lowLevel.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [...enabled.values()].map((d) => ({
      name: d.name,
      description: d.description,
      inputSchema: publicSchema(d),
    })),
  }));

  lowLevel.setRequestHandler(CallToolRequestSchema, async (request) => {
    const def = enabled.get(request.params.name);
    if (!def) {
      return fail({
        error: 'validation_error',
        message: `Unknown or disabled tool: ${request.params.name}`,
      });
    }
    try {
      return await callTool(def, request.params.arguments ?? {}, options, clientFactory);
    } catch (e) {
      return mapError(e);
    }
  });
}

async function callTool(
  def: ToolDef,
  raw: Record<string, unknown>,
  options: RuntimeOptions,
  clientFactory: ClientFactory,
): Promise<ToolResult> {
  const problems = argumentProblems(def, raw);
  if (problems.length > 0) return fail({ error: 'validation_error', message: problems.join('; ') });
  const { dry_run: dryRun, confirm, ...rest } = raw;
  const parsed = def.inputSchema.safeParse(rest);
  if (!parsed.success)
    return fail({ error: 'validation_error', message: formatIssues(parsed.error) });
  const args = parsed.data;

  if (def.kind === 'read') return ok(await def.handler(args, clientFactory()));

  if (dryRun === true) return ok({ dry_run: true, ...(redact(spec(def, args)) as object) });

  const destructive = destructiveDef(def, args);
  if (destructive) {
    if (!options.allowDestructive) {
      return fail({
        error: 'destructive_disabled',
        message: `${def.name} with these arguments is destructive and ABM_ALLOW_DESTRUCTIVE is not enabled.`,
      });
    }
    if (confirm !== true) {
      return fail({
        error: 'confirmation_required',
        message: `${destructive.describeEffect(args)}. Call again with confirm: true to proceed (or dry_run: true to preview).`,
      });
    }
  }
  return ok(await run(def, args, clientFactory));
}

/** The def when this call is destructive (so it has describeEffect), else undefined. */
function destructiveDef(
  def: RequestToolDef,
  args: unknown,
): DestructiveToolDef | MixedToolDef | undefined {
  if (def.kind === 'destructive') return def;
  return def.isDestructive !== undefined && def.isDestructive(args) ? def : undefined;
}

function spec(def: RequestToolDef, args: unknown) {
  return def.buildRequest(args);
}

async function run(
  def: RequestToolDef,
  args: unknown,
  clientFactory: ClientFactory,
): Promise<unknown> {
  const client = clientFactory();
  if (def.handler) return def.handler(args, client);
  const { method, path, query, body } = spec(def, args);
  return client.request(method, path, { query, body });
}
