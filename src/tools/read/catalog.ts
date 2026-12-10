import type { ToolDef } from '../types.js';
import { BUSINESS, enc, getTool, idSchema, listTool } from './helpers.js';

export const catalogReadTools: ToolDef[] = [
  listTool({
    name: 'list_configurations',
    description: 'List MDM configurations defined in the org.',
    path: '/v1/configurations',
    key: 'configurations',
    what: 'configurations',
  }),
  getTool(
    {
      name: 'get_configuration',
      description: 'Get details for one configuration by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('configuration_id', 'The configuration id.'),
    },
    (a) => `/v1/configurations/${enc(a.configuration_id)}`,
  ),
  listTool({
    name: 'list_apps',
    description: 'List apps available in the org (e.g. from Apps and Books / VPP).',
    path: '/v1/apps',
    key: 'apps',
    what: 'apps',
  }),
  getTool(
    {
      name: 'get_app',
      description: 'Get details for one app by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('app_id', 'The app id (from list_apps).'),
    },
    (a) => `/v1/apps/${enc(a.app_id)}`,
  ),
  listTool({
    name: 'list_packages',
    description: 'List packages defined in the org.',
    path: '/v1/packages',
    key: 'packages',
    what: 'packages',
  }),
  getTool(
    {
      name: 'get_package',
      description: 'Get details for one package by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('package_id', 'The package id.'),
    },
    (a) => `/v1/packages/${enc(a.package_id)}`,
  ),
] as ToolDef[];
