import { z } from 'zod';
import type { RequestSpec, ToolDef } from '../types.js';
import { BUSINESS, enc } from '../read/helpers.js';

interface Relation {
  /** Tool-name suffix (add_blueprint_<kind>). */
  kind: string;
  /** create_blueprint argument holding initial ids. */
  createArg: string;
  /** Apple relationship path segment and relationships key. */
  rel: string;
  /** JSON:API resource type of the linked ids. */
  type: string;
  label: string;
}

const RELATIONS: Relation[] = [
  { kind: 'apps', createArg: 'app_ids', rel: 'apps', type: 'apps', label: 'app' },
  {
    kind: 'configurations',
    createArg: 'configuration_ids',
    rel: 'configurations',
    type: 'configurations',
    label: 'configuration',
  },
  {
    kind: 'devices',
    createArg: 'device_ids',
    rel: 'orgDevices',
    type: 'orgDevices',
    label: 'device',
  },
  {
    kind: 'packages',
    createArg: 'package_ids',
    rel: 'packages',
    type: 'packages',
    label: 'package',
  },
  {
    kind: 'user_groups',
    createArg: 'user_group_ids',
    rel: 'userGroups',
    type: 'userGroups',
    label: 'user group',
  },
  { kind: 'users', createArg: 'user_ids', rel: 'users', type: 'users', label: 'user' },
];

const linkage = (type: string, ids: string[]) => ids.map((id) => ({ type, id }));
const blueprintId = z.string().min(1).describe('The blueprint id (from list_blueprints).');

interface CreateArgs {
  name: string;
  description?: string;
  [idArg: string]: unknown;
}

const createSchema = z.object({
  name: z.string().min(1).describe('Blueprint name.'),
  description: z.string().optional().describe('Blueprint description.'),
  ...Object.fromEntries(
    RELATIONS.map((r) => [
      r.createArg,
      z
        .array(z.string().min(1))
        .optional()
        .describe(`Optional ${r.label} ids to attach when creating.`),
    ]),
  ),
});

const createBlueprint: ToolDef<CreateArgs> = {
  name: 'create_blueprint',
  description:
    'Create a blueprint, optionally attaching initial apps, configurations, devices, packages, user groups and users by id.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: createSchema as unknown as z.ZodType<CreateArgs>,
  buildRequest(args): RequestSpec {
    const attributes: Record<string, unknown> = { name: args.name };
    if (args.description !== undefined) attributes.description = args.description;
    const relationships: Record<string, unknown> = {};
    for (const r of RELATIONS) {
      const ids = args[r.createArg] as string[] | undefined;
      if (ids?.length) relationships[r.rel] = { data: linkage(r.type, ids) };
    }
    const data: Record<string, unknown> = { type: 'blueprints', attributes };
    if (Object.keys(relationships).length) data.relationships = relationships;
    return { method: 'POST', path: '/v1/blueprints', body: { data } };
  },
};

interface UpdateArgs {
  blueprint_id: string;
  name?: string;
  description?: string;
}

const updateBlueprint: ToolDef<UpdateArgs> = {
  name: 'update_blueprint',
  description:
    'Rename a blueprint or change its description. To change linked apps, devices, etc. use the add_blueprint_* / remove_blueprint_* tools.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z
    .object({
      blueprint_id: blueprintId,
      name: z.string().min(1).optional().describe('New name.'),
      description: z.string().optional().describe('New description.'),
    })
    .refine((a) => a.name !== undefined || a.description !== undefined, {
      message: 'Provide at least one of name or description',
    }),
  buildRequest(args): RequestSpec {
    const attributes: Record<string, unknown> = {};
    if (args.name !== undefined) attributes.name = args.name;
    if (args.description !== undefined) attributes.description = args.description;
    return {
      method: 'PATCH',
      path: `/v1/blueprints/${enc(args.blueprint_id)}`,
      body: { data: { type: 'blueprints', id: args.blueprint_id, attributes } },
    };
  },
};

const deleteBlueprint: ToolDef<{ blueprint_id: string }> = {
  name: 'delete_blueprint',
  description: 'Delete a blueprint. Destructive: needs ABM_ALLOW_DESTRUCTIVE and confirm: true.',
  kind: 'destructive',
  scopes: BUSINESS,
  inputSchema: z.object({ blueprint_id: blueprintId }),
  describeEffect: (a) => `delete_blueprint will permanently delete blueprint ${a.blueprint_id}`,
  buildRequest: (a) => ({ method: 'DELETE', path: `/v1/blueprints/${enc(a.blueprint_id)}` }),
};

interface LinkArgs {
  blueprint_id: string;
  ids: string[];
}

function linkTool(r: Relation, action: 'add' | 'remove'): ToolDef<LinkArgs> {
  const adding = action === 'add';
  return {
    name: `${action}_blueprint_${r.kind}`,
    description: adding
      ? `Attach ${r.label} ids to a blueprint.`
      : `Detach ${r.label} ids from a blueprint (reversible with add_blueprint_${r.kind}).`,
    kind: 'write',
    scopes: BUSINESS,
    inputSchema: z.object({
      blueprint_id: blueprintId,
      ids: z.array(z.string().min(1)).min(1).describe(`${r.label} ids.`),
    }),
    buildRequest: (a) => ({
      method: adding ? 'POST' : 'DELETE',
      path: `/v1/blueprints/${enc(a.blueprint_id)}/relationships/${r.rel}`,
      body: { data: linkage(r.type, a.ids) },
    }),
  };
}

export const blueprintWriteTools: ToolDef[] = [
  createBlueprint,
  updateBlueprint,
  deleteBlueprint,
  ...RELATIONS.flatMap((r) => [linkTool(r, 'add'), linkTool(r, 'remove')]),
] as ToolDef[];
