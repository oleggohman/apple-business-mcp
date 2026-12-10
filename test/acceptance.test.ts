import { describe, expect, it } from 'vitest';
import { ALL_TOOLS } from '../src/tools/index.js';
import { connect, runtimeOptions } from './helpers/mcp.js';

// Acceptance matrix: exact tool sets per (flags) x (scope). Literal lists on
// purpose, so an accidental registration change fails loudly.

const PORTED_READS = [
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

const NEW_READS = [
  'get_device_activation_lock_status',
  'get_mdm_command_execution',
  'list_webhooks',
  'get_webhook',
  'list_webhook_deliveries',
];

const WRITES = [
  'add_blueprint_apps',
  'add_blueprint_configurations',
  'add_blueprint_devices',
  'add_blueprint_packages',
  'add_blueprint_user_groups',
  'add_blueprint_users',
  'create_blueprint',
  'create_configuration',
  'create_device_activity',
  'create_mdm_server',
  'create_webhook',
  'execute_mdm_command',
  'ping_webhook',
  'redeliver_webhook_delivery',
  'remove_blueprint_apps',
  'remove_blueprint_configurations',
  'remove_blueprint_devices',
  'remove_blueprint_packages',
  'remove_blueprint_user_groups',
  'remove_blueprint_users',
  'update_blueprint',
  'update_configuration',
  'update_mdm_server',
  'update_webhook',
];

const DESTRUCTIVE = [
  'delete_blueprint',
  'delete_configuration',
  'delete_mdm_server',
  'delete_webhook',
];

const SCHOOL_READS = [
  'get_device_activation_lock_status',
  'get_device_activity',
  'get_device_applecare_coverage',
  'get_device_assigned_server',
  'get_device_assigned_server_id',
  'get_mdm_server',
  'get_org_device',
  'list_devices_for_mdm_server',
  'list_mdm_servers',
  'list_org_devices',
];

const SCHOOL_WRITES = ['create_device_activity'];

async function toolNames(scope: string, allowWrites: boolean, allowDestructive: boolean) {
  const host =
    scope === 'school.api' ? 'https://api-school.apple.com' : 'https://api-business.apple.com';
  const mcp = await connect(
    ALL_TOOLS,
    runtimeOptions({ scope, host, allowWrites, allowDestructive }),
    () => {
      throw new Error('no client expected: listing tools must not touch credentials');
    },
  );
  const names = await mcp.names();
  await mcp.close();
  return names;
}

const sorted = (...lists: string[][]) => lists.flat().sort();

describe('acceptance: tool registration matrix', () => {
  it('ported and new read sets have the expected sizes', () => {
    expect(PORTED_READS).toHaveLength(34);
    expect(NEW_READS).toHaveLength(5);
    expect(WRITES).toHaveLength(24);
    expect(DESTRUCTIVE).toHaveLength(4);
  });

  it('business, writes off: 34 ported + 5 new reads only', async () => {
    expect(await toolNames('business.api', false, false)).toEqual(sorted(PORTED_READS, NEW_READS));
  });

  it('business, writes on: reads + non-destructive writes', async () => {
    expect(await toolNames('business.api', true, false)).toEqual(
      sorted(PORTED_READS, NEW_READS, WRITES),
    );
  });

  it('business, writes + destructive: everything', async () => {
    const names = await toolNames('business.api', true, true);
    expect(names).toEqual(sorted(PORTED_READS, NEW_READS, WRITES, DESTRUCTIVE));
    expect(names).toHaveLength(67);
    expect(names).toHaveLength(new Set(names).size);
  });

  it('ALL_TOOLS has no duplicate (name, scope) pair', () => {
    const pairs = ALL_TOOLS.flatMap((t) => t.scopes.map((s) => `${t.name}@${s}`));
    expect(pairs).toHaveLength(new Set(pairs).size);
  });

  it('every tool has an object input schema (needed to reject unknown arguments)', () => {
    for (const t of ALL_TOOLS) {
      expect(typeof (t.inputSchema as { shape?: unknown }).shape, t.name).toBe('object');
    }
  });

  it('destructive flag alone does not enable writes', async () => {
    expect(await toolNames('business.api', false, true)).toEqual(sorted(PORTED_READS, NEW_READS));
  });

  it('school, writes off: device/MDM-server reads only', async () => {
    expect(await toolNames('school.api', false, false)).toEqual(sorted(SCHOOL_READS));
  });

  it('school, writes on or destructive: only create_device_activity is added', async () => {
    const expected = sorted(SCHOOL_READS, SCHOOL_WRITES);
    expect(await toolNames('school.api', true, false)).toEqual(expected);
    expect(await toolNames('school.api', true, true)).toEqual(expected);
  });
});
