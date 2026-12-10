import { z } from 'zod';
import type { QueryValue } from '../../client.js';
import type { ToolDef } from '../types.js';
import {
  BUSINESS,
  enc,
  getTool,
  idSchema,
  limitSchema,
  listTool,
  relationTool,
} from './helpers.js';

const auditEvents: ToolDef<{
  start_timestamp: string;
  end_timestamp: string;
  actor_id?: string;
  subject_id?: string;
  event_type?: string;
  limit: number;
}> = {
  name: 'get_audit_events',
  description:
    'Get organization audit events within a time window. start_timestamp and end_timestamp are REQUIRED by the API (ISO 8601).',
  kind: 'read',
  scopes: BUSINESS,
  inputSchema: z.object({
    start_timestamp: z
      .string()
      .min(1)
      .describe('Start of the window, ISO 8601 (e.g. 2026-07-01T00:00:00Z). Required.'),
    end_timestamp: z
      .string()
      .min(1)
      .describe('End of the window, ISO 8601 (e.g. 2026-07-24T00:00:00Z). Required.'),
    actor_id: z.string().optional().describe('Optional: filter by the actor (who) id.'),
    subject_id: z.string().optional().describe('Optional: filter by the subject (what) id.'),
    event_type: z.string().optional().describe('Optional: filter by audit event type.'),
    limit: limitSchema(200, 'events'),
  }),
  handler: async (args, client) => {
    const query: Record<string, QueryValue> = {
      'filter[startTimestamp]': args.start_timestamp,
      'filter[endTimestamp]': args.end_timestamp,
    };
    if (args.actor_id) query['filter[actorId]'] = args.actor_id;
    if (args.subject_id) query['filter[subjectId]'] = args.subject_id;
    if (args.event_type) query['filter[type]'] = args.event_type;
    return { auditEvents: await client.getPaginated('/v1/auditEvents', query, args.limit) };
  },
};

export const identityReadTools: ToolDef[] = [
  listTool({
    name: 'list_users',
    description: 'List managed Apple Account users in the org.',
    path: '/v1/users',
    key: 'users',
    what: 'users',
  }),
  getTool(
    {
      name: 'get_user',
      description: 'Get details for one user by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('user_id', 'The user id (from list_users).'),
    },
    (a) => `/v1/users/${enc(a.user_id)}`,
  ),
  listTool({
    name: 'list_user_groups',
    description: 'List user groups in the org.',
    path: '/v1/userGroups',
    key: 'userGroups',
    what: 'user groups',
  }),
  getTool(
    {
      name: 'get_user_group',
      description: 'Get details for one user group by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('user_group_id', 'The user group id (from list_user_groups).'),
    },
    (a) => `/v1/userGroups/${enc(a.user_group_id)}`,
  ),
  relationTool({
    name: 'list_user_group_user_ids',
    description: 'List the user ids that belong to a user group.',
    collection: 'userGroups',
    idArg: 'user_group_id',
    idKey: 'userGroupId',
    rel: 'users',
    key: 'users',
    idDescription: 'The user group id.',
  }),
  listTool({
    name: 'list_organizational_units',
    description: 'List organizational units in the org.',
    path: '/v1/organizationalUnits',
    key: 'organizationalUnits',
    what: 'org units',
  }),
  getTool(
    {
      name: 'get_organizational_unit',
      description: 'Get details for one organizational unit by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('org_unit_id', 'The organizational unit id.'),
    },
    (a) => `/v1/organizationalUnits/${enc(a.org_unit_id)}`,
  ),
  relationTool({
    name: 'list_organizational_unit_user_ids',
    description: 'List the user ids that belong to an organizational unit.',
    collection: 'organizationalUnits',
    idArg: 'org_unit_id',
    idKey: 'organizationalUnitId',
    rel: 'users',
    key: 'users',
    idDescription: 'The organizational unit id.',
  }),
  auditEvents,
] as ToolDef[];
