import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MDM_DEVICE_FILTER_KEYS, ORG_DEVICE_FILTER_KEYS } from '../../src/tools/read/filters.js';
import { deviceReadTools } from '../../src/tools/read/devices.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

async function run(
  name: string,
  args: Record<string, unknown>,
  respond: (n: number) => unknown = () => ({ data: [{ id: 'x' }] }),
) {
  // calls are recorded before respond runs, so subtract the current one
  const api = fakeApi(() => respond(api.calls.length - 1));
  const mcp = await connect(deviceReadTools, runtimeOptions(), () => api.client);
  const result = await mcp.call(name, args);
  await mcp.close();
  const first = api.calls[0] ? new URL(api.calls[0].url) : undefined;
  return {
    result,
    calls: api.calls,
    path: first?.pathname,
    query: first ? Object.fromEntries(first.searchParams) : undefined,
  };
}

const rows: {
  tool: string;
  args: Record<string, unknown>;
  path: string;
  query?: Record<string, string>;
  key?: string;
}[] = [
  { tool: 'list_mdm_servers', args: {}, path: '/v1/mdmServers', key: 'mdmServers' },
  { tool: 'get_mdm_server', args: { server_id: 's/1' }, path: '/v1/mdmServers/s%2F1' },
  {
    tool: 'list_devices_for_mdm_server',
    args: { server_id: 'S1' },
    path: '/v1/mdmServers/S1/relationships/devices',
    key: 'devices',
  },
  { tool: 'list_org_devices', args: {}, path: '/v1/orgDevices', key: 'devices' },
  {
    tool: 'list_org_devices',
    args: { filters: { serialNumber: 'C02', 'addedToOrgDateTime[GTE]': '2026-01-01T00:00:00Z' } },
    path: '/v1/orgDevices',
    query: {
      'filter[serialNumber]': 'C02',
      'filter[addedToOrgDateTime][GTE]': '2026-01-01T00:00:00Z',
    },
    key: 'devices',
  },
  { tool: 'get_org_device', args: { serial_number: 'C 02' }, path: '/v1/orgDevices/C%2002' },
  {
    tool: 'get_device_assigned_server',
    args: { serial_number: 'C02' },
    path: '/v1/orgDevices/C02/assignedServer',
  },
  {
    tool: 'get_device_assigned_server_id',
    args: { serial_number: 'C02' },
    path: '/v1/orgDevices/C02/relationships/assignedServer',
  },
  {
    tool: 'get_device_applecare_coverage',
    args: { serial_number: 'C02' },
    path: '/v1/orgDevices/C02/appleCareCoverage',
  },
  { tool: 'get_device_activity', args: { activity_id: 'a1' }, path: '/v1/orgDeviceActivities/a1' },
  {
    tool: 'get_device_activation_lock_status',
    args: { serial_number: 'C02' },
    path: '/v1/orgDevices/C02/activationLockStatus',
  },
  { tool: 'list_mdm_enrolled_devices', args: {}, path: '/v1/mdmDevices', key: 'mdmDevices' },
  {
    tool: 'list_mdm_enrolled_devices',
    args: { filters: { platform: 'iOS', 'osVersion[LT]': '18.0', isSupervised: 'true' } },
    path: '/v1/mdmDevices',
    query: {
      'filter[platform]': 'iOS',
      'filter[osVersion][LT]': '18.0',
      'filter[isSupervised]': 'true',
    },
    key: 'mdmDevices',
  },
  {
    tool: 'get_mdm_enrolled_device_details',
    args: { device_id: 'd1' },
    path: '/v1/mdmDevices/d1/details',
  },
  {
    tool: 'get_mdm_command_execution',
    args: { command_execution_id: 'c1' },
    path: '/v1/mdmCommandExecutions/c1',
  },
];

describe('device read tools', () => {
  it.each(rows)('$tool $args', async (row) => {
    const { result, calls, path, query } = await run(row.tool, row.args);
    expect(result.isError).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('GET');
    expect(path).toBe(row.path);
    expect(query).toEqual(row.query ?? {});
    if (row.key) expect(result.json[row.key]).toEqual([{ id: 'x' }]);
    else expect(result.json).toEqual({ data: [{ id: 'x' }] });
  });

  it('adds serverId to list_devices_for_mdm_server output', async () => {
    const { result } = await run('list_devices_for_mdm_server', { server_id: 'S1' });
    expect(result.json.serverId).toBe('S1');
  });

  it('applies the Python default limits (100 / 200 / all)', async () => {
    const many = () => ({ data: Array.from({ length: 250 }, (_, i) => ({ id: String(i) })) });
    const org = await run('list_org_devices', {}, many);
    expect(org.result.json.devices).toHaveLength(100);
    const mdm = await run('list_mdm_enrolled_devices', {}, many);
    expect(mdm.result.json.mdmDevices).toHaveLength(100);
    const perServer = await run('list_devices_for_mdm_server', { server_id: 'S' }, many);
    expect(perServer.result.json.devices).toHaveLength(200);
    const servers = await run('list_mdm_servers', {}, many);
    expect(servers.result.json.mdmServers).toHaveLength(250);
  });

  it('limit 0 follows links.next to the end; explicit limit caps', async () => {
    const pages = (n: number) =>
      n === 0
        ? {
            data: [{ id: '1' }],
            links: { next: 'https://api-business.apple.com/v1/orgDevices?cursor=abc' },
          }
        : { data: [{ id: '2' }] };
    const all = await run('list_org_devices', { limit: 0 }, pages);
    expect(all.result.json.devices).toEqual([{ id: '1' }, { id: '2' }]);
    expect(all.calls).toHaveLength(2);
    const one = await run('list_org_devices', { limit: 1 }, pages);
    expect(one.result.json.devices).toEqual([{ id: '1' }]);
    expect(one.calls).toHaveLength(1);
  });

  it('rejects unknown filter keys with validation_error and no HTTP call', async () => {
    const org = await run('list_org_devices', { filters: { colour: 'red' } });
    expect(org.result.isError).toBe(true);
    expect(org.result.json.error).toBe('validation_error');
    expect(org.result.json.message).toContain('colour');
    expect(org.calls).toHaveLength(0);
    // an mdmDevices-only key is not valid for orgDevices
    const wrong = await run('list_org_devices', { filters: { platform: 'iOS' } });
    expect(wrong.result.json.error).toBe('validation_error');
    const mdm = await run('list_mdm_enrolled_devices', { filters: { status: 'x' } });
    expect(mdm.result.json.error).toBe('validation_error');
  });

  it('rejects a negative limit', async () => {
    const r = await run('list_org_devices', { limit: -1 });
    expect(r.result.json.error).toBe('validation_error');
  });

  it('registers school-supported tools only under school.api', async () => {
    const api = fakeApi();
    const mcp = await connect(
      deviceReadTools,
      runtimeOptions({ scope: 'school.api', host: 'https://api-school.apple.com' }),
      () => api.client,
    );
    const names = await mcp.names();
    await mcp.close();
    expect(names).toContain('get_device_activation_lock_status');
    expect(names).toContain('list_org_devices');
    expect(names).not.toContain('list_mdm_enrolled_devices');
    expect(names).not.toContain('get_mdm_enrolled_device_details');
    expect(names).not.toContain('get_mdm_command_execution');
  });
});

describe('filter key constants', () => {
  const doc = readFileSync(new URL('../../docs/apple-api-reference.md', import.meta.url), 'utf8');
  const keysFor = (endpoint: string): string[] => {
    const line = doc.split('\n').find((l) => l.startsWith(`| \`${endpoint}\``)) ?? '';
    return [...line.matchAll(/query:filter\[([A-Za-z]+)\](\[(?:GT|GTE|LT|LTE)\])?/g)].map(
      (m) => m[1] + (m[2] ?? ''),
    );
  };

  it('match docs/apple-api-reference.md exactly', () => {
    expect([...ORG_DEVICE_FILTER_KEYS].sort()).toEqual(keysFor('GET /v1/orgDevices').sort());
    expect([...MDM_DEVICE_FILTER_KEYS].sort()).toEqual(keysFor('GET /v1/mdmDevices').sort());
  });
});
