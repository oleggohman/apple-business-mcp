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

interface CreateArgs {
  name: string;
  enabled: boolean;
  event_types: (typeof EVENT_TYPES)[number][];
  secret: string;
  url: string;
}

const createWebhook: ToolDef<CreateArgs> = {
  name: 'create_webhook',
  description:
    'Create a webhook that receives Apple Business event notifications. The secret is write-only (Apple never returns it).',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    name: z.string().min(1).describe('Name of the webhook.'),
    enabled: z.boolean().describe('Whether the webhook is enabled.'),
    event_types: eventTypes,
    secret: z.string().min(1).describe('Shared secret used to sign deliveries.'),
    url: httpsUrl,
  }),
  buildRequest: (a): RequestSpec => ({
    method: 'POST',
    path: '/v1/webhooks',
    body: {
      data: {
        type: 'webhooks',
        attributes: {
          name: a.name,
          enabled: a.enabled,
          eventTypes: a.event_types,
          secret: a.secret,
          url: a.url,
        },
      },
    },
  }),
};

interface UpdateArgs {
  webhook_id: string;
  name?: string;
  enabled?: boolean;
  event_types?: (typeof EVENT_TYPES)[number][];
  secret?: string;
  url?: string;
}

const updateWebhook: ToolDef<UpdateArgs> = {
  name: 'update_webhook',
  description: 'Update a webhook. Only the given fields change.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    webhook_id: webhookId,
    name: z.string().min(1).optional().describe('New name.'),
    enabled: z.boolean().optional().describe('Enable or disable the webhook.'),
    event_types: eventTypes.optional(),
    secret: z.string().min(1).optional().describe('New shared secret.'),
    url: httpsUrl.optional(),
  }),
  buildRequest(a): RequestSpec {
    const attributes: Record<string, unknown> = {};
    if (a.name !== undefined) attributes.name = a.name;
    if (a.enabled !== undefined) attributes.enabled = a.enabled;
    if (a.event_types) attributes.eventTypes = a.event_types;
    if (a.secret !== undefined) attributes.secret = a.secret;
    if (a.url !== undefined) attributes.url = a.url;
    if (!Object.keys(attributes).length) {
      throw new ToolValidationError(
        'Provide at least one of name, enabled, event_types, secret, url',
      );
    }
    return {
      method: 'PATCH',
      path: `/v1/webhooks/${enc(a.webhook_id)}`,
      body: { data: { type: 'webhooks', id: a.webhook_id, attributes } },
    };
  },
};

const deleteWebhook: ToolDef<{ webhook_id: string }> = {
  name: 'delete_webhook',
  description: 'Delete a webhook. Destructive: needs ABM_ALLOW_DESTRUCTIVE and confirm: true.',
  kind: 'destructive',
  scopes: BUSINESS,
  inputSchema: z.object({ webhook_id: webhookId }),
  describeEffect: (a) => `delete_webhook will permanently delete webhook ${a.webhook_id}`,
  buildRequest: (a) => ({ method: 'DELETE', path: `/v1/webhooks/${enc(a.webhook_id)}` }),
};

const pingWebhook: ToolDef<{ webhook_id: string }> = {
  name: 'ping_webhook',
  description: 'Send a test ping to a webhook.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({ webhook_id: webhookId }),
  buildRequest: (a) => ({
    method: 'POST',
    path: '/v1/webhookPings',
    body: {
      data: {
        type: 'webhookPings',
        relationships: { webhook: { data: { type: 'webhooks', id: a.webhook_id } } },
      },
    },
  }),
};

const redeliver: ToolDef<{ delivery_id: string }> = {
  name: 'redeliver_webhook_delivery',
  description: 'Redeliver a webhook delivery, using an existing delivery as the template.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    delivery_id: z.string().min(1).describe('The delivery id (from list_webhook_deliveries).'),
  }),
  buildRequest: (a) => ({
    method: 'POST',
    path: '/v1/webhookDeliveries',
    body: {
      data: {
        type: 'webhookDeliveries',
        relationships: { template: { data: { type: 'webhookDeliveries', id: a.delivery_id } } },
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
] as ToolDef[];
