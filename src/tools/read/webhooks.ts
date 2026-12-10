import { z } from 'zod';
import type { QueryValue } from '../../client.js';
import type { ToolDef } from '../types.js';
import { BUSINESS, enc, getTool, idSchema, limitSchema, listTool } from './helpers.js';

const listDeliveries: ToolDef<{
  webhook_id: string;
  delivery_state?: string;
  created_at_or_after?: string;
  created_before?: string;
  include?: string;
  limit: number;
}> = {
  name: 'list_webhook_deliveries',
  description:
    'List delivery attempts for a webhook, optionally filtered by state and creation time.',
  kind: 'read',
  scopes: BUSINESS,
  inputSchema: z.object({
    webhook_id: z.string().min(1).describe('The webhook id (from list_webhooks).'),
    delivery_state: z.string().optional().describe('Optional: filter by delivery state.'),
    created_at_or_after: z
      .string()
      .optional()
      .describe('Optional: only deliveries created at or after this ISO 8601 time.'),
    created_before: z
      .string()
      .optional()
      .describe('Optional: only deliveries created before this ISO 8601 time.'),
    include: z.string().optional().describe('Optional: related resources to include (e.g. event).'),
    limit: limitSchema(100, 'deliveries'),
  }),
  handler: async (args, client) => {
    const query: Record<string, QueryValue> = {};
    if (args.delivery_state) query['filter[deliveryState]'] = args.delivery_state;
    if (args.created_at_or_after)
      query['filter[createdDateTimeAtOrAfter]'] = args.created_at_or_after;
    if (args.created_before) query['filter[createdDateTimeAtBefore]'] = args.created_before;
    if (args.include) query.include = args.include;
    return {
      webhookId: args.webhook_id,
      deliveries: await client.getPaginated(
        `/v1/webhooks/${enc(args.webhook_id)}/deliveries`,
        query,
        args.limit,
      ),
    };
  },
};

export const webhookReadTools: ToolDef[] = [
  listTool({
    name: 'list_webhooks',
    description: 'List webhooks configured in the org.',
    path: '/v1/webhooks',
    key: 'webhooks',
    what: 'webhooks',
  }),
  getTool(
    {
      name: 'get_webhook',
      description: 'Get details for one webhook by id.',
      scopes: BUSINESS,
      inputSchema: idSchema('webhook_id', 'The webhook id (from list_webhooks).'),
    },
    (a) => `/v1/webhooks/${enc(a.webhook_id)}`,
  ),
  listDeliveries,
] as ToolDef[];
