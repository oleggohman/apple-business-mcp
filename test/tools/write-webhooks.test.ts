import { describe, expect, it } from 'vitest';
import type { RuntimeOptions } from '../../src/config.js';
import { webhookWriteTools } from '../../src/tools/write/webhooks.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

async function run(
  name: string,
  args: Record<string, unknown>,
  opts: Partial<RuntimeOptions> = { allowWrites: true },
) {
  const api = fakeApi(() => ({ data: { id: 'w1' } }));
  const mcp = await connect(webhookWriteTools, runtimeOptions(opts), () => api.client);
  const result = await mcp.call(name, args);
  await mcp.close();
  return { result, calls: api.calls };
}

const path = (url: string) => new URL(url).pathname;
const EVENT = 'ORG_DEVICE_ATTRIBUTE_CHANGED';
const create = {
  name: 'Hook',
  enabled: true,
  event_types: [EVENT],
  secret: 'topsecret',
  url: 'https://example.com/hook',
};

describe('webhook write tools', () => {
  it('registers writes only with writes on and delete only with destructive', async () => {
    const list = async (opts: Partial<RuntimeOptions>) => {
      const mcp = await connect(webhookWriteTools, runtimeOptions(opts), () => fakeApi().client);
      const names = await mcp.names();
      await mcp.close();
      return names;
    };
    expect(await list({})).toEqual([]);
    expect(await list({ allowWrites: true })).toEqual([
      'create_webhook',
      'ping_webhook',
      'redeliver_webhook_delivery',
      'update_webhook',
    ]);
    expect(await list({ allowWrites: true, allowDestructive: true })).toContain('delete_webhook');
  });

  it('is not registered under school scope', async () => {
    const mcp = await connect(
      webhookWriteTools,
      runtimeOptions({ scope: 'school.api', allowWrites: true, allowDestructive: true }),
      () => fakeApi().client,
    );
    expect(await mcp.names()).toEqual([]);
    await mcp.close();
  });

  describe('create_webhook', () => {
    it('posts attributes', async () => {
      const r = await run('create_webhook', create);
      expect(r.result.isError).toBe(false);
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe('/v1/webhooks');
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'webhooks',
          attributes: {
            name: 'Hook',
            enabled: true,
            eventTypes: [EVENT],
            secret: 'topsecret',
            url: 'https://example.com/hook',
          },
        },
      });
    });

    it('rejects missing fields, empty events, unknown event and non-https url', async () => {
      const bad: Record<string, unknown>[] = [
        { ...create, name: undefined },
        { ...create, enabled: undefined },
        { ...create, secret: undefined },
        { ...create, event_types: [] },
        { ...create, event_types: ['NOPE'] },
        { ...create, url: 'http://example.com/hook' },
        { ...create, url: 'not a url' },
      ];
      for (const args of bad) {
        const r = await run('create_webhook', args);
        expect(r.result.json.error).toBe('validation_error');
        expect(r.calls).toHaveLength(0);
      }
    });

    it('dry_run redacts the secret and makes no HTTP call', async () => {
      const r = await run('create_webhook', { ...create, dry_run: true });
      expect(r.calls).toHaveLength(0);
      expect(r.result.json.dry_run).toBe(true);
      expect(JSON.stringify(r.result.json)).not.toContain('topsecret');
    });

    it('dry_run redacts credentials embedded in the url', async () => {
      const url = 'https://hookuser:hookpass@example.com/hook';
      const r = await run('create_webhook', { ...create, url, dry_run: true });
      expect(r.result.json.body.data.attributes.url).toBe('https://<redacted>@example.com/hook');
      expect(JSON.stringify(r.result.json)).not.toContain('hookpass');
    });
  });

  describe('update_webhook', () => {
    it('patches only given attributes', async () => {
      const r = await run('update_webhook', { webhook_id: 'w/1', enabled: false, name: 'New' });
      expect(r.calls[0]?.method).toBe('PATCH');
      expect(path(r.calls[0]!.url)).toBe('/v1/webhooks/w%2F1');
      expect(r.calls[0]?.body).toEqual({
        data: { type: 'webhooks', id: 'w/1', attributes: { name: 'New', enabled: false } },
      });
    });

    it('maps event_types, secret and url', async () => {
      const r = await run('update_webhook', {
        webhook_id: 'w1',
        event_types: [EVENT],
        secret: 's',
        url: 'https://example.com/x',
      });
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'webhooks',
          id: 'w1',
          attributes: { eventTypes: [EVENT], secret: 's', url: 'https://example.com/x' },
        },
      });
    });

    it('rejects an empty update and bad url', async () => {
      for (const args of [{ webhook_id: 'w1' }, { webhook_id: 'w1', url: 'http://example.com' }]) {
        const r = await run('update_webhook', args);
        expect(r.result.json.error).toBe('validation_error');
        expect(r.calls).toHaveLength(0);
      }
    });

    it('dry_run redacts the secret', async () => {
      const r = await run('update_webhook', {
        webhook_id: 'w1',
        secret: 'topsecret',
        dry_run: true,
      });
      expect(r.calls).toHaveLength(0);
      expect(JSON.stringify(r.result.json)).not.toContain('topsecret');
    });
  });

  describe('delete_webhook', () => {
    const on = { allowWrites: true, allowDestructive: true };

    it('requires confirm', async () => {
      const r = await run('delete_webhook', { webhook_id: 'w1' }, on);
      expect(r.result.json.error).toBe('confirmation_required');
      expect(r.calls).toHaveLength(0);
    });

    it('deletes with confirm', async () => {
      const r = await run('delete_webhook', { webhook_id: 'w/1', confirm: true }, on);
      expect(r.calls[0]?.method).toBe('DELETE');
      expect(path(r.calls[0]!.url)).toBe('/v1/webhooks/w%2F1');
    });

    it('is not registered without the destructive flag', async () => {
      const r = await run('delete_webhook', { webhook_id: 'w1', confirm: true });
      expect(r.result.isError).toBe(true);
      expect(r.result.json).toEqual({
        error: 'validation_error',
        message: 'Unknown or disabled tool: delete_webhook',
      });
      expect(r.calls).toHaveLength(0);
    });
  });

  describe('ping_webhook', () => {
    it('posts a webhookPings relationship', async () => {
      const r = await run('ping_webhook', { webhook_id: 'w1' });
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe('/v1/webhookPings');
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'webhookPings',
          relationships: { webhook: { data: { type: 'webhooks', id: 'w1' } } },
        },
      });
    });

    it('dry_run previews', async () => {
      const r = await run('ping_webhook', { webhook_id: 'w1', dry_run: true });
      expect(r.result.json.dry_run).toBe(true);
      expect(r.calls).toHaveLength(0);
    });
  });

  describe('redeliver_webhook_delivery', () => {
    it('posts a webhookDeliveries template relationship', async () => {
      const r = await run('redeliver_webhook_delivery', { delivery_id: 'd1' });
      expect(r.calls[0]?.method).toBe('POST');
      expect(path(r.calls[0]!.url)).toBe('/v1/webhookDeliveries');
      expect(r.calls[0]?.body).toEqual({
        data: {
          type: 'webhookDeliveries',
          relationships: { template: { data: { type: 'webhookDeliveries', id: 'd1' } } },
        },
      });
    });

    it('requires delivery_id', async () => {
      const r = await run('redeliver_webhook_delivery', {});
      expect(r.result.json.error).toBe('validation_error');
    });
  });
});

describe('webhook write tools: unknown arguments', () => {
  it('rejects a misspelt key and sends nothing', async () => {
    const r = await run('update_webhook', {
      webhook_id: 'w1',
      enabled: false,
      event_type: [EVENT],
    });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toContain('event_type');
    expect(r.calls).toHaveLength(0);
  });
});
