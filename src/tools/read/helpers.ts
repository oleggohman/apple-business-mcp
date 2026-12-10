import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { ToolDef } from '../types.js';

export const BOTH = ['business.api', 'school.api'];
export const BUSINESS = ['business.api'];

/** Encodes an id as one URL path segment; '.' and '..' would be collapsed by URL parsing. */
export function enc(id: string): string {
  if (id === '.' || id === '..') throw new ToolValidationError(`Invalid id '${id}'`);
  return encodeURIComponent(id);
}

export const limitSchema = (def: number, what: string) =>
  z
    .number()
    .int()
    .min(0)
    .default(def)
    .describe(`Max ${what} to return (0 = all${def === 0 ? ', the default' : ''}).`);

/** Object schema with one required string id argument. */
export const idSchema = <K extends string>(arg: K, description: string) =>
  z.object({ [arg]: z.string().min(1).describe(description) } as Record<K, z.ZodString>);

/** Simple GET returning the raw Apple response. */
export function getTool<A>(
  def: Pick<ToolDef<A>, 'name' | 'description' | 'inputSchema'> & { scopes?: string[] },
  path: (args: A) => string,
): ToolDef<A> {
  return {
    kind: 'read',
    scopes: BOTH,
    ...def,
    handler: (args, client) => client.request('GET', path(args)),
  };
}

/** Paginated collection GET; output is `{[key]: items}` (business scope only). */
export function listTool(def: {
  name: string;
  description: string;
  path: string;
  key: string;
  what: string;
  defaultLimit?: number;
}): ToolDef<{ limit: number }> {
  return {
    name: def.name,
    description: def.description,
    kind: 'read',
    scopes: BUSINESS,
    inputSchema: z.object({ limit: limitSchema(def.defaultLimit ?? 100, def.what) }),
    handler: async (args, client) => ({
      [def.key]: await client.getPaginated(def.path, {}, args.limit),
    }),
  };
}

/** Paginated relationship GET under `/v1/<collection>/{id}/relationships/<rel>`. */
export function relationTool(def: {
  name: string;
  description: string;
  collection: string;
  idArg: string;
  idKey: string;
  rel: string;
  key: string;
  idDescription: string;
}): ToolDef<Record<string, unknown> & { limit: number }> {
  return {
    name: def.name,
    description: def.description,
    kind: 'read',
    scopes: BUSINESS,
    inputSchema: z.object({
      [def.idArg]: z.string().min(1).describe(def.idDescription),
      limit: limitSchema(0, 'ids'),
    }) as unknown as z.ZodType<Record<string, unknown> & { limit: number }>,
    handler: async (args, client) => {
      const id = String(args[def.idArg]);
      return {
        [def.idKey]: id,
        [def.key]: await client.getPaginated(
          `/v1/${def.collection}/${enc(id)}/relationships/${def.rel}`,
          {},
          args.limit,
        ),
      };
    },
  };
}
