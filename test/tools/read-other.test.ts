import { describe, expect, it } from 'vitest';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { blueprintReadTools } from '../../src/tools/read/blueprints.js';
import { catalogReadTools } from '../../src/tools/read/catalog.js';
import { identityReadTools } from '../../src/tools/read/identity.js';
import { fakeApi } from '../helpers/fakeFetch.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

const defs = [...blueprintReadTools, ...catalogReadTools, ...identityReadTools];

async function run(name: string, args: Record<string, unknown>, respond?: (n: number) => unknown) {
  const api = fakeApi(() => (respond ?? (() => ({ data: [{ id: 'x' }] })))(api.calls.length - 1));
  const mcp = await connect(defs, runtimeOptions(), () => api.client);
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
  extra?: Record<string, string>;
}[] = [
  { tool: 'list_blueprints', args: {}, path: '/v1/blueprints', key: 'blueprints' },
  { tool: 'get_blueprint', args: { blueprint_id: 'b/1' }, path: '/v1/blueprints/b%2F1' },
  ...(
    [
      ['list_blueprint_device_ids', 'orgDevices'],
      ['list_blueprint_app_ids', 'apps'],
      ['list_blueprint_configuration_ids', 'configurations'],
      ['list_blueprint_package_ids', 'packages'],
      ['list_blueprint_user_group_ids', 'userGroups'],
      ['list_blueprint_user_ids', 'users'],
    ] as const
  ).map(([tool, rel]) => ({
    tool,
    args: { blueprint_id: 'B1' },
    path: `/v1/blueprints/B1/relationships/${rel}`,
    key: rel,
    extra: { blueprintId: 'B1' },
  })),
  { tool: 'list_configurations', args: {}, path: '/v1/configurations', key: 'configurations' },
  { tool: 'get_configuration', args: { configuration_id: 'c1' }, path: '/v1/configurations/c1' },
  { tool: 'list_apps', args: {}, path: '/v1/apps', key: 'apps' },
  { tool: 'get_app', args: { app_id: 'a1' }, path: '/v1/apps/a1' },
  { tool: 'list_packages', args: {}, path: '/v1/packages', key: 'packages' },
  { tool: 'get_package', args: { package_id: 'p1' }, path: '/v1/packages/p1' },
  { tool: 'list_users', args: {}, path: '/v1/users', key: 'users' },
  { tool: 'get_user', args: { user_id: 'u 1' }, path: '/v1/users/u%201' },
  { tool: 'list_user_groups', args: {}, path: '/v1/userGroups', key: 'userGroups' },
  { tool: 'get_user_group', args: { user_group_id: 'g1' }, path: '/v1/userGroups/g1' },
  {
    tool: 'list_user_group_user_ids',
    args: { user_group_id: 'g1' },
    path: '/v1/userGroups/g1/relationships/users',
    key: 'users',
    extra: { userGroupId: 'g1' },
  },
  {
    tool: 'list_organizational_units',
    args: {},
    path: '/v1/organizationalUnits',
    key: 'organizationalUnits',
  },
  {
    tool: 'get_organizational_unit',
    args: { org_unit_id: 'o1' },
    path: '/v1/organizationalUnits/o1',
  },
  {
    tool: 'list_organizational_unit_user_ids',
    args: { org_unit_id: 'o1' },
    path: '/v1/organizationalUnits/o1/relationships/users',
    key: 'users',
    extra: { organizationalUnitId: 'o1' },
  },
  {
    tool: 'get_audit_events',
    args: { start_timestamp: '2026-07-01T00:00:00Z', end_timestamp: '2026-07-02T00:00:00Z' },
    path: '/v1/auditEvents',
    query: {
      'filter[startTimestamp]': '2026-07-01T00:00:00Z',
      'filter[endTimestamp]': '2026-07-02T00:00:00Z',
    },
    key: 'auditEvents',
  },
  {
    tool: 'get_audit_events',
    args: {
      start_timestamp: 's',
      end_timestamp: 'e',
      actor_id: 'A',
      subject_id: 'S',
      event_type: 'T',
    },
    path: '/v1/auditEvents',
    query: {
      'filter[startTimestamp]': 's',
      'filter[endTimestamp]': 'e',
      'filter[actorId]': 'A',
      'filter[subjectId]': 'S',
      'filter[type]': 'T',
    },
    key: 'auditEvents',
  },
];

describe('remaining read tools', () => {
  it('covers 23 distinct tools', () => {
    expect(new Set(rows.map((r) => r.tool)).size).toBe(23);
  });

  it.each(rows)('$tool $args', async (row) => {
    const { result, calls, path, query } = await run(row.tool, row.args);
    expect(result.isError).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('GET');
    expect(path).toBe(row.path);
    expect(query).toEqual(row.query ?? {});
    if (row.key) expect(result.json[row.key]).toEqual([{ id: 'x' }]);
    else expect(result.json).toEqual({ data: [{ id: 'x' }] });
    for (const [k, v] of Object.entries(row.extra ?? {})) expect(result.json[k]).toBe(v);
  });

  it('applies the Python default limits (100 list, 0 relations, 200 audit)', async () => {
    const many = () => ({ data: Array.from({ length: 250 }, (_, i) => ({ id: String(i) })) });
    expect((await run('list_users', {}, many)).result.json.users).toHaveLength(100);
    expect(
      (await run('list_blueprint_user_ids', { blueprint_id: 'b' }, many)).result.json.users,
    ).toHaveLength(250);
    const audit = await run('get_audit_events', { start_timestamp: 's', end_timestamp: 'e' }, many);
    expect(audit.result.json.auditEvents).toHaveLength(200);
  });

  it('audit events require start and end timestamps', async () => {
    const r = await run('get_audit_events', { start_timestamp: 's' });
    expect(r.result.isError).toBe(true);
    expect(r.result.json.error).toBe('validation_error');
    expect(r.calls).toHaveLength(0);
  });

  it('requires ids for get/relation tools and rejects negative limits', async () => {
    expect((await run('get_blueprint', {})).result.json.error).toBe('validation_error');
    expect((await run('list_apps', { limit: -1 })).result.json.error).toBe('validation_error');
  });
});

// Literal copy of READ_TOOLS from the Python server.py (34 tools).
const PYTHON_READ_TOOLS = [
  'list_mdm_servers',
  'get_mdm_server',
  'list_devices_for_mdm_server',
  'list_org_devices',
  'get_org_device',
  'get_device_assigned_server',
  'get_device_assigned_server_id',
  'get_device_applecare_coverage',
  'get_device_activity',
  'list_mdm_enrolled_devices',
  'get_mdm_enrolled_device_details',
  'list_blueprints',
  'get_blueprint',
  'list_blueprint_device_ids',
  'list_blueprint_app_ids',
  'list_blueprint_configuration_ids',
  'list_blueprint_package_ids',
  'list_blueprint_user_group_ids',
  'list_blueprint_user_ids',
  'list_configurations',
  'get_configuration',
  'list_apps',
  'get_app',
  'list_packages',
  'get_package',
  'list_users',
  'get_user',
  'list_user_groups',
  'get_user_group',
  'list_user_group_user_ids',
  'list_organizational_units',
  'get_organizational_unit',
  'list_organizational_unit_user_ids',
  'get_audit_events',
];

describe('ported tool set', () => {
  it('registers all 34 ported tool names under business.api', async () => {
    const api = fakeApi();
    const mcp = await connect(ALL_TOOLS, runtimeOptions(), () => api.client);
    const names = await mcp.names();
    await mcp.close();
    expect(PYTHON_READ_TOOLS).toHaveLength(34);
    for (const n of PYTHON_READ_TOOLS) expect(names).toContain(n);
  });

  it('registers only the device tools under school.api', async () => {
    const api = fakeApi();
    const mcp = await connect(
      ALL_TOOLS,
      runtimeOptions({ scope: 'school.api', host: 'https://api-school.apple.com' }),
      () => api.client,
    );
    const names = await mcp.names();
    await mcp.close();
    for (const n of [
      'list_blueprints',
      'get_audit_events',
      'list_users',
      'list_apps',
      'list_configurations',
      'list_organizational_units',
    ]) {
      expect(names).not.toContain(n);
    }
    expect(names).toContain('list_org_devices');
  });
});

describe('path-traversal ids', () => {
  it.each([
    ['get_blueprint', { blueprint_id: '..' }],
    ['get_blueprint', { blueprint_id: '.' }],
    ['list_blueprint_user_ids', { blueprint_id: '..' }],
    ['get_user', { user_id: '..' }],
  ])('%s %j is a validation_error with no HTTP call', async (name, args) => {
    const r = await run(name, args);
    expect(r.result.isError).toBe(true);
    expect(r.result.json.error).toBe('validation_error');
    expect(r.calls).toHaveLength(0);
  });
});
