import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';
import { BUSINESS, enc } from '../read/helpers.js';

const idList = (label: string) =>
  z.array(z.string().min(1)).optional().describe(`Optional ${label} ids to attach when creating.`);

// One optional id list per relation, keyed by its create_blueprint argument.
const relationFields = {
  app_ids: idList('app'),
  configuration_ids: idList('configuration'),
  device_ids: idList('device'),
  package_ids: idList('package'),
  user_group_ids: idList('user group'),
  user_ids: idList('user'),
};

interface Relation {
  /** Tool-name suffix (add_blueprint_<kind>). */
  kind: string;
  /** create_blueprint argument holding initial ids. */
  createArg: keyof typeof relationFields;
  /** Apple relationship path segment and key; also the JSON:API type of the linked ids. */
  rel: string;
  label: string;
}

const RELATIONS: Relation[] = [
  { kind: 'apps', createArg: 'app_ids', rel: 'apps', label: 'app' },
  {
    kind: 'configurations',
    createArg: 'configuration_ids',
    rel: 'configurations',
    label: 'configuration',
  },
  {
    kind: 'devices',
    createArg: 'device_ids',
    rel: 'orgDevices',
    label: 'device',
  },
  {
    kind: 'packages',
    createArg: 'package_ids',
    rel: 'packages',
    label: 'package',
  },
  {
    kind: 'user_groups',
    createArg: 'user_group_ids',
    rel: 'userGroups',
    label: 'user group',
  },
  { kind: 'users', createArg: 'user_ids', rel: 'users', label: 'user' },
];

const linkage = (type: string, ids: string[]) => ids.map((id) => ({ type, id }));
const blueprintId = z.string().min(1).describe('The blueprint id (from list_blueprints).');

const createSchema = z.object({
  name: z.string().min(1).describe('Blueprint name.'),
  description: z.string().optional().describe('Blueprint description.'),
  ...relationFields,
});

const createBlueprint: ToolDef<z.infer<typeof createSchema>> = {
  name: 'create_blueprint',
  description:
    'Create a blueprint, optionally attaching initial apps, configurations, devices, packages, user groups and users by id.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: createSchema,
  buildRequest(args): RequestSpec {
    const attributes: Record<string, unknown> = { name: args.name };
    if (args.description !== undefined) attributes.description = args.description;
    const relationships: Record<string, unknown> = {};
    for (const r of RELATIONS) {
      const ids = args[r.createArg];
      if (ids?.length) relationships[r.rel] = { data: linkage(r.rel, ids) };
    }
    const data: Record<string, unknown> = { type: 'blueprints', attributes };
    if (Object.keys(relationships).length) data.relationships = relationships;
    return { method: 'POST', path: '/v1/blueprints', body: { data } };
  },
};

const updateSchema = z.object({
  blueprint_id: blueprintId,
  name: z.string().min(1).optional().describe('New name.'),
  description: z.string().optional().describe('New description.'),
});

const updateBlueprint: ToolDef<z.infer<typeof updateSchema>> = {
  name: 'update_blueprint',
  description:
    'Rename a blueprint or change its description. To change linked apps, devices, etc. use the add_blueprint_* / remove_blueprint_* tools.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: updateSchema,
  buildRequest(args): RequestSpec {
    const attributes: Record<string, unknown> = {};
    if (args.name !== undefined) attributes.name = args.name;
    if (args.description !== undefined) attributes.description = args.description;
    if (!Object.keys(attributes).length) {
      throw new ToolValidationError('Provide at least one of name or description');
    }
    return {
      method: 'PATCH',
      path: `/v1/blueprints/${enc(args.blueprint_id)}`,
      body: { data: { type: 'blueprints', id: args.blueprint_id, attributes } },
    };
  },
};

const deleteSchema = z.object({ blueprint_id: blueprintId });

const deleteBlueprint: ToolDef<z.infer<typeof deleteSchema>> = {
  name: 'delete_blueprint',
  description: 'Delete a blueprint. Destructive: needs ABM_ALLOW_DESTRUCTIVE and confirm: true.',
  kind: 'destructive',
  scopes: BUSINESS,
  inputSchema: deleteSchema,
  describeEffect: (args) =>
    `delete_blueprint will permanently delete blueprint ${args.blueprint_id}`,
  buildRequest: (args) => ({ method: 'DELETE', path: `/v1/blueprints/${enc(args.blueprint_id)}` }),
};

const linkSchema = (label: string) =>
  z.object({
    blueprint_id: blueprintId,
    ids: z.array(z.string().min(1)).min(1).describe(`${label} ids.`),
  });

function linkTool(
  r: Relation,
  action: 'add' | 'remove',
): ToolDef<z.infer<ReturnType<typeof linkSchema>>> {
  const adding = action === 'add';
  return {
    name: `${action}_blueprint_${r.kind}`,
    description: adding
      ? `Attach ${r.label} ids to a blueprint.`
      : `Detach ${r.label} ids from a blueprint (reversible with add_blueprint_${r.kind}).`,
    kind: 'write',
    scopes: BUSINESS,
    inputSchema: linkSchema(r.label),
    buildRequest: (args) => ({
      method: adding ? 'POST' : 'DELETE',
      path: `/v1/blueprints/${enc(args.blueprint_id)}/relationships/${r.rel}`,
      body: { data: linkage(r.rel, args.ids) },
    }),
  };
}

export const blueprintWriteTools: ToolDef[] = [
  createBlueprint,
  updateBlueprint,
  deleteBlueprint,
  ...RELATIONS.flatMap((r) => [linkTool(r, 'add'), linkTool(r, 'remove')]),
];
