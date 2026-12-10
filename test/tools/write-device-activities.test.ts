import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { deviceActivityWriteTools } from '../../src/tools/write/deviceActivities.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';
import type { RuntimeOptions } from '../../src/config.js';

async function run(
  args: Record<string, unknown>,
  opts: Partial<RuntimeOptions> = { allowWrites: true },
) {
  const api = fakeApi(() => ({ data: { id: 'act1' } }));
  const mcp = await connect(deviceActivityWriteTools, runtimeOptions(opts), () => api.client);
  const result = await mcp.call('create_device_activity', args);
  await mcp.close();
  return { result, calls: api.calls };
}

type Listed = { inputSchema: { properties?: unknown } } | undefined;
const activityEnum = (t: Listed) =>
  (t?.inputSchema.properties as Record<string, { enum: string[] }>).activity_type?.enum;
const rels = (body: unknown) =>
  (body as { data: { relationships: Record<string, { data: { id: string } }> } }).data
    .relationships;

const daysAhead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

describe('create_device_activity', () => {
  it('ASSIGN_DEVICES posts the Apple example body', async () => {
    const r = await run({
      activity_type: 'ASSIGN_DEVICES',
      serial_numbers: ['C02A', 'C02B'],
      mdm_server_id: 'S1',
    });
    expect(r.result.isError).toBe(false);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.method).toBe('POST');
    expect(new URL(r.calls[0]!.url).pathname).toBe('/v1/orgDeviceActivities');
    expect(r.calls[0]?.body).toEqual({
      data: {
        type: 'orgDeviceActivities',
        attributes: { activityType: 'ASSIGN_DEVICES' },
        relationships: {
          mdmServer: { data: { type: 'mdmServers', id: 'S1' } },
          devices: {
            data: [
              { type: 'orgDevices', id: 'C02A' },
              { type: 'orgDevices', id: 'C02B' },
            ],
          },
        },
      },
    });
  });

  it('ASSIGN_DEVICES requires mdm_server_id', async () => {
    const r = await run({ activity_type: 'ASSIGN_DEVICES', serial_numbers: ['C02A'] });
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toMatch(/mdm_server_id/);
    expect(r.calls).toHaveLength(0);
  });

  it('rejects empty serial_numbers and unknown activity types', async () => {
    const a = await run({
      activity_type: 'ASSIGN_DEVICES',
      serial_numbers: [],
      mdm_server_id: 'S',
    });
    expect(a.result.json.error).toBe('validation_error');
    const b = await run({ activity_type: 'NOPE', serial_numbers: ['C'] });
    expect(b.result.json.error).toBe('validation_error');
  });

  it('deadline types need a deadline within 90 days', async () => {
    const base = {
      activity_type: 'ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE',
      serial_numbers: ['C02A'],
      mdm_server_id: 'S1',
    };
    const missing = await run(base);
    expect(missing.result.json.error).toBe('validation_error');
    expect(missing.result.json.message).toMatch(/mdm_migration_deadline/);
    const bad = await run({ ...base, mdm_migration_deadline: 'tomorrow-ish' });
    expect(bad.result.json.error).toBe('validation_error');
    const far = await run({ ...base, mdm_migration_deadline: daysAhead(91) });
    expect(far.result.json.error).toBe('validation_error');
    expect(far.result.json.message).toMatch(/90 days/);
    expect(far.calls).toHaveLength(0);

    const deadline = daysAhead(30);
    const good = await run({ ...base, mdm_migration_deadline: deadline });
    expect(good.result.isError).toBe(false);
    expect(good.calls[0]?.body).toMatchObject({
      data: {
        attributes: {
          activityType: 'ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE',
          activityTypeMetadata: { mdmMigrationDeadlineDateTime: deadline },
        },
        relationships: { mdmServer: { data: { id: 'S1' } } },
      },
    });
  });

  it('UPDATE_MDM_MIGRATION_DEADLINE needs a deadline but not a server', async () => {
    const args = { activity_type: 'UPDATE_MDM_MIGRATION_DEADLINE', serial_numbers: ['C02A'] };
    expect((await run(args)).result.json.error).toBe('validation_error');
    const ok = await run({ ...args, mdm_migration_deadline: daysAhead(10) });
    expect(ok.result.isError).toBe(false);
    expect(rels(ok.calls[0]?.body).mdmServer).toBeUndefined();
  });

  it('mdm_server_id is accepted for non-ASSIGN types', async () => {
    const r = await run(
      { activity_type: 'UNASSIGN_DEVICES', serial_numbers: ['C'], mdm_server_id: 'S1' },
      { allowWrites: true, allowDestructive: true },
    );
    expect(r.result.json.error).toBe('confirmation_required');
    const ok = await run(
      {
        activity_type: 'UNASSIGN_DEVICES',
        serial_numbers: ['C'],
        mdm_server_id: 'S1',
        confirm: true,
      },
      { allowWrites: true, allowDestructive: true },
    );
    expect(ok.result.isError).toBe(false);
    expect(rels(ok.calls[0]?.body).mdmServer?.data.id).toBe('S1');
  });

  describe.each(['UNASSIGN_DEVICES', 'RELEASE_DEVICES', 'CANCEL_MDM_MIGRATION'])('%s', (type) => {
    const args = { activity_type: type, serial_numbers: ['C02A'] };
    it('is destructive_disabled when the flag is off, even with confirm', async () => {
      const r = await run({ ...args, confirm: true });
      expect(r.result.json.error).toBe('destructive_disabled');
      expect(r.calls).toHaveLength(0);
    });
    it('needs confirm when destructive is on', async () => {
      const r = await run(args, { allowWrites: true, allowDestructive: true });
      expect(r.result.json.error).toBe('confirmation_required');
      expect(r.result.json.message).toMatch(/C02A/);
      expect(r.calls).toHaveLength(0);
    });
    it('executes with confirm', async () => {
      const r = await run(
        { ...args, confirm: true },
        { allowWrites: true, allowDestructive: true },
      );
      expect(r.result.isError).toBe(false);
      expect(r.calls).toHaveLength(1);
    });
    it('dry_run previews without an HTTP call', async () => {
      const r = await run({ ...args, dry_run: true });
      expect(r.result.json).toMatchObject({
        dry_run: true,
        method: 'POST',
        path: '/v1/orgDeviceActivities',
      });
      expect(r.calls).toHaveLength(0);
    });
  });

  it('ASSIGN_DEVICES needs no confirm and no destructive flag', async () => {
    const r = await run({
      activity_type: 'ASSIGN_DEVICES',
      serial_numbers: ['C'],
      mdm_server_id: 'S1',
    });
    expect(r.result.isError).toBe(false);
  });

  it('is not registered when writes are off', async () => {
    const api = fakeApi();
    const mcp = await connect(ALL_TOOLS, runtimeOptions(), () => api.client);
    expect(await mcp.names()).not.toContain('create_device_activity');
    await mcp.close();
  });

  it('school scope allows only ASSIGN_DEVICES and UNASSIGN_DEVICES', async () => {
    const school = { scope: 'school.api', host: 'https://api-school.apple.com', allowWrites: true };
    const api = fakeApi();
    const mcp = await connect(ALL_TOOLS, runtimeOptions(school), () => api.client);
    expect(await mcp.names()).toContain('create_device_activity');
    const tool = (await mcp.client.listTools()).tools.find(
      (t) => t.name === 'create_device_activity',
    );
    const enumValues = activityEnum(tool);
    expect(enumValues).toEqual(['ASSIGN_DEVICES', 'UNASSIGN_DEVICES']);
    const bad = await mcp.call('create_device_activity', {
      activity_type: 'RELEASE_DEVICES',
      serial_numbers: ['C'],
      confirm: true,
    });
    expect(bad.json.error).toBe('validation_error');
    const good = await mcp.call('create_device_activity', {
      activity_type: 'ASSIGN_DEVICES',
      serial_numbers: ['C'],
      mdm_server_id: 'S1',
    });
    expect(good.isError).toBe(false);
    await mcp.close();

    const biz = await connect(ALL_TOOLS, runtimeOptions({ allowWrites: true }), () => api.client);
    const t2 = (await biz.client.listTools()).tools.find(
      (t) => t.name === 'create_device_activity',
    );
    expect(activityEnum(t2)).toHaveLength(6);
    await biz.close();
  });
});

describe('create_device_activity: unknown arguments', () => {
  it('rejects a misspelt mdm_server key and sends nothing', async () => {
    const r = await run(
      { activity_type: 'UNASSIGN_DEVICES', serial_numbers: ['C'], mdm_server: 'S1', confirm: true },
      { allowWrites: true, allowDestructive: true },
    );
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toContain('mdm_server');
    expect(r.calls).toHaveLength(0);
  });
});

describe('create_device_activity: deadline boundaries (fixed clock)', () => {
  const NOW = Date.parse('2026-06-01T12:00:00Z');
  const DAY = 86_400_000;
  const base = { activity_type: 'UPDATE_MDM_MIGRATION_DEADLINE', serial_numbers: ['C02A'] };
  const at = (ms: number) => new Date(ms).toISOString();

  afterEach(() => {
    vi.useRealTimers();
  });

  const withDeadline = async (deadline: string) => {
    // Only Date is faked so the in-memory MCP round trip keeps real timers.
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    return run({ ...base, mdm_migration_deadline: deadline });
  };

  it('accepts exactly 90 days ahead and rejects one millisecond more', async () => {
    const edge = await withDeadline(at(NOW + 90 * DAY));
    expect(edge.result.isError).toBe(false);
    expect(edge.calls).toHaveLength(1);
    const over = await withDeadline(at(NOW + 90 * DAY + 1));
    expect(over.result.json.error).toBe('validation_error');
    expect(over.result.json.message).toMatch(/90 days/);
    expect(over.calls).toHaveLength(0);
  });

  it.each([at(NOW - DAY), at(NOW)])('rejects the non-future deadline %s', async (deadline) => {
    const r = await withDeadline(deadline);
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toMatch(/in the future/);
    expect(r.calls).toHaveLength(0);
  });

  it('accepts a numeric UTC offset and passes the value through unchanged', async () => {
    const r = await withDeadline('2026-06-11T10:00:00+02:00');
    expect(r.result.isError).toBe(false);
    expect(r.calls[0]?.body).toMatchObject({
      data: {
        attributes: {
          activityTypeMetadata: { mdmMigrationDeadlineDateTime: '2026-06-11T10:00:00+02:00' },
        },
      },
    });
  });

  it.each([
    ['2026-06-11T10:00:00', /time zone/],
    ['2026-06-11', /ISO 8601 date-time/],
  ])('rejects %s (no time zone)', async (deadline, reason) => {
    const r = await withDeadline(deadline);
    expect(r.result.json.error).toBe('validation_error');
    expect(r.result.json.message).toMatch(reason);
    expect(r.calls).toHaveLength(0);
  });
});

describe('create_device_activity: school scope', () => {
  const school = { scope: 'school.api', host: 'https://api-school.apple.com', allowWrites: true };
  const args = { activity_type: 'UNASSIGN_DEVICES', serial_numbers: ['C02A'] };

  async function runSchool(a: Record<string, unknown>, opts: Partial<RuntimeOptions> = {}) {
    const api = fakeApi(() => ({ data: { id: 'act1' } }));
    const mcp = await connect(ALL_TOOLS, runtimeOptions({ ...school, ...opts }), () => api.client);
    const tool = (await mcp.client.listTools()).tools.find(
      (t) => t.name === 'create_device_activity',
    );
    const result = await mcp.call('create_device_activity', a);
    await mcp.close();
    return { result, calls: api.calls, tool };
  }

  it('UNASSIGN_DEVICES is destructive_disabled without the flag, even with confirm', async () => {
    const r = await runSchool({ ...args, confirm: true });
    expect(r.result.json.error).toBe('destructive_disabled');
    expect(r.calls).toHaveLength(0);
  });

  it('UNASSIGN_DEVICES needs confirm when destructive is on, then executes', async () => {
    const r = await runSchool(args, { allowDestructive: true });
    expect(r.result.json.error).toBe('confirmation_required');
    expect(r.calls).toHaveLength(0);
    const ok = await runSchool({ ...args, confirm: true }, { allowDestructive: true });
    expect(ok.result.isError).toBe(false);
    expect(ok.calls).toHaveLength(1);
  });

  it('describes only the school activity types', async () => {
    const { tool } = await runSchool({ ...args, dry_run: true });
    const text = JSON.stringify(tool);
    expect(text).toContain('UNASSIGN_DEVICES');
    expect(text).not.toMatch(/RELEASE_DEVICES|MIGRATION/);
  });
});
