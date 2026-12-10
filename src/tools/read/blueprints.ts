import { z } from 'zod';
import type { ToolDef } from '../types.js';
import { BUSINESS, enc, getTool, listTool, relationTool } from './helpers.js';

const blueprintRel = (
  name: string,
  rel: string,
  key: string,
  what: string,
): ToolDef<Record<string, unknown> & { limit: number }> =>
  relationTool({
    name,
    description: `List the ${what} ids attached to a blueprint.`,
    collection: 'blueprints',
    idArg: 'blueprint_id',
    idKey: 'blueprintId',
    rel,
    key,
    idDescription: 'The blueprint id (from list_blueprints).',
  });

export const blueprintReadTools: ToolDef[] = [
  listTool({
    name: 'list_blueprints',
    description: 'List device blueprints (declarative device setup groupings) in the org.',
    path: '/v1/blueprints',
    key: 'blueprints',
    what: 'blueprints',
  }),
  getTool(
    {
      name: 'get_blueprint',
      description: 'Get details for one blueprint by id.',
      scopes: BUSINESS,
      inputSchema: z.object({
        blueprint_id: z.string().min(1).describe('The blueprint id (from list_blueprints).'),
      }),
    },
    (a) => `/v1/blueprints/${enc(a.blueprint_id)}`,
  ),
  blueprintRel('list_blueprint_device_ids', 'orgDevices', 'orgDevices', 'org-device'),
  blueprintRel('list_blueprint_app_ids', 'apps', 'apps', 'app'),
  blueprintRel(
    'list_blueprint_configuration_ids',
    'configurations',
    'configurations',
    'configuration',
  ),
  blueprintRel('list_blueprint_package_ids', 'packages', 'packages', 'package'),
  blueprintRel('list_blueprint_user_group_ids', 'userGroups', 'userGroups', 'user-group'),
  blueprintRel('list_blueprint_user_ids', 'users', 'users', 'user'),
] as ToolDef[];
