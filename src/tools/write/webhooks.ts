import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';
import { BUSINESS, enc } from '../read/helpers.js';

// Copied verbatim from docs/apple-api-reference.md (WebhookEventType).
const EVENT_TYPES = [
  'ORG_DEVICE_ATTRIBUTE_CHANGED',
  'ORG_DEVICE_ATTRIBUTE_MIGRATION_DETAILS_CHANGED',
  'ORG_DEVICE_RELATIONSHIP_ASSIGNED_SERVER_CHANGED',
  'ORG_DEVICE_RELATIONSHIP_WARRANTY_CHANGED',
] as const;

const webhookId = z.string().min(1).describe('The webhook id (from list_webhooks).');
const httpsUrl = z
  .string()
  .url()
  .refine((u) => u.toLowerCase().startsWith('https://'), 'url must use https')
  .describe('The https URL that receives webhook event notifications.');
const eventTypes = z
  .array(z.enum(EVENT_TYPES))
  .min(1)
  .describe('Event types the webhook subscribes to.');

const createSchema = z.object({
  name: z.string().min(1).describe('Name of the webhook.'),
  enabled: z.boolean().describe('Whether the webhook is enabled.'),
  event_types: eventTypes,
  secret: z.string().min(1).describe('Shared secret used to sign deliveries.'),
  url: httpsUrl,
});

const createWebhook: ToolDef<z.infer<typeof createSchema>> = {
  name: 'create_webhook',
  description:
    'Create a webhook that receives Apple Business event notifications. The secret is write-only (Apple never returns it).',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: createSchema,
  buildRequest: (args): RequestSpec => ({
    method: 'POST',
    path: '/v1/webhooks',
    body: {
      data: {
        type: 'webhooks',
        attributes: {
          name: args.name,
          enabled: args.enabled,
          eventTypes: args.event_types,
          secret: args.secret,
          url: args.url,
        },
      },
    },
  }),
};

const updateSchema = z.object({
  webhook_id: webhookId,
  name: z.string().min(1).optional().describe('New name.'),
  enabled: z.boolean().optional().describe('Enable or disable the webhook.'),
  event_types: eventTypes.optional(),
  secret: z.string().min(1).optional().describe('New shared secret.'),
  url: httpsUrl.optional(),
});

const updateWebhook: ToolDef<z.infer<typeof updateSchema>> = {
  name: 'update_webhook',
  description: 'Update a webhook. Only the given fields change.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: updateSchema,
  buildRequest(args): RequestSpec {
    const attributes: Record<string, unknown> = {};
    if (args.name !== undefined) attributes.name = args.name;
    if (args.enabled !== undefined) attributes.enabled = args.enabled;
    if (args.event_types) attributes.eventTypes = args.event_types;
    if (args.secret !== undefined) attributes.secret = args.secret;
    if (args.url !== undefined) attributes.url = args.url;
    if (!Object.keys(attributes).length) {
      throw new ToolValidationError(
        'Provide at least one of name, enabled, event_types, secret, url',
      );
    }
    return {
      method: 'PATCH',
      path: `/v1/webhooks/${enc(args.webhook_id)}`,
      body: { data: { type: 'webhooks', id: args.webhook_id, attributes } },
    };
  },
};

// Shared by delete_webhook and ping_webhook.
const webhookIdSchema = z.object({ webhook_id: webhookId });

const deleteWebhook: ToolDef<z.infer<typeof webhookIdSchema>> = {
  name: 'delete_webhook',
  description: 'Delete a webhook. Destructive: needs ABM_ALLOW_DESTRUCTIVE and confirm: true.',
  kind: 'destructive',
  scopes: BUSINESS,
  inputSchema: webhookIdSchema,
  describeEffect: (args) => `delete_webhook will permanently delete webhook ${args.webhook_id}`,
  buildRequest: (args) => ({ method: 'DELETE', path: `/v1/webhooks/${enc(args.webhook_id)}` }),
};

const pingWebhook: ToolDef<z.infer<typeof webhookIdSchema>> = {
  name: 'ping_webhook',
  description: 'Send a test ping to a webhook.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: webhookIdSchema,
  buildRequest: (args) => ({
    method: 'POST',
    path: '/v1/webhookPings',
    body: {
      data: {
        type: 'webhookPings',
        relationships: { webhook: { data: { type: 'webhooks', id: args.webhook_id } } },
      },
    },
  }),
};

const redeliverSchema = z.object({
  delivery_id: z.string().min(1).describe('The delivery id (from list_webhook_deliveries).'),
});

const redeliver: ToolDef<z.infer<typeof redeliverSchema>> = {
  name: 'redeliver_webhook_delivery',
  description: 'Redeliver a webhook delivery, using an existing delivery as the template.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: redeliverSchema,
  buildRequest: (args) => ({
    method: 'POST',
    path: '/v1/webhookDeliveries',
    body: {
      data: {
        type: 'webhookDeliveries',
        relationships: { template: { data: { type: 'webhookDeliveries', id: args.delivery_id } } },
      },
    },
  }),
};

export const webhookWriteTools: ToolDef[] = [
  createWebhook,
  updateWebhook,
  deleteWebhook,
  pingWebhook,
  redeliver,
];
