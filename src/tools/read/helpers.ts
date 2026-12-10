import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { ToolDef } from '../types.js';

export const BOTH = ['business.api', 'school.api'];
export const BUSINESS = ['business.api'];
export const SCHOOL = ['school.api'];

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

const listSchema = (what: string) => z.object({ limit: limitSchema(100, what) });

/** Simple GET returning the raw Apple response (business scope unless `scopes` is given). */
export function getTool<A>(
  def: Pick<ToolDef<A>, 'name' | 'description' | 'inputSchema'> & { scopes?: string[] },
  path: (args: A) => string,
): ToolDef<A> {
  return {
    kind: 'read',
    scopes: BUSINESS,
    ...def,
    handler: (args, client) => client.request('GET', path(args)),
  };
}

/** Paginated collection GET; output is `{[key]: items}` (business scope unless `scopes` is given). */
export function listTool(def: {
  name: string;
  description: string;
  path: string;
  key: string;
  what: string;
  scopes?: string[];
}): ToolDef<z.infer<ReturnType<typeof listSchema>>> {
  return {
    name: def.name,
    description: def.description,
    kind: 'read',
    scopes: def.scopes ?? BUSINESS,
    inputSchema: listSchema(def.what),
    handler: async (args, client) => ({
      [def.key]: await client.getPaginated(def.path, {}, args.limit),
    }),
  };
}

/**
 * Paginated relationship GET under `/v1/<collection>/{id}/relationships/<rel>`;
 * `rel` is also the output key (business scope unless `scopes` is given).
 */
export function relationTool(def: {
  name: string;
  description: string;
  collection: string;
  idArg: string;
  idKey: string;
  rel: string;
  idDescription: string;
  scopes?: string[];
}): ToolDef<Record<string, unknown> & { limit: number }> {
  const idField: Record<string, z.ZodString> = {
    [def.idArg]: z.string().min(1).describe(def.idDescription),
  };
  return {
    name: def.name,
    description: def.description,
    kind: 'read',
    scopes: def.scopes ?? BUSINESS,
    inputSchema: z.object({ ...idField, limit: limitSchema(0, 'ids') }),
    handler: async (args, client) => {
      const id = String(args[def.idArg]);
      return {
        [def.idKey]: id,
        [def.rel]: await client.getPaginated(
          `/v1/${def.collection}/${enc(id)}/relationships/${def.rel}`,
          {},
          args.limit,
        ),
      };
    },
  };
}
