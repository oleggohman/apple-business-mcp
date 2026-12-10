import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';

const ALL_TYPES = [
  'ASSIGN_DEVICES',
  'UNASSIGN_DEVICES',
  'ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE',
  'UPDATE_MDM_MIGRATION_DEADLINE',
  'CANCEL_MDM_MIGRATION',
  'RELEASE_DEVICES',
] as const;
// Apple School Manager supports only plain assign/unassign.
const SCHOOL_TYPES = ['ASSIGN_DEVICES', 'UNASSIGN_DEVICES'] as const;

const DESTRUCTIVE_TYPES = new Set<string>([
  'UNASSIGN_DEVICES',
  'RELEASE_DEVICES',
  'CANCEL_MDM_MIGRATION',
]);
const NEEDS_SERVER = (t: string) => t === 'ASSIGN_DEVICES' || t.startsWith('ASSIGN_DEVICES_');
const NEEDS_DEADLINE = (t: string) => t.endsWith('_DEADLINE');
const MAX_DEADLINE_DAYS = 90;

interface Args {
  activity_type: string;
  serial_numbers: string[];
  mdm_server_id?: string;
  mdm_migration_deadline?: string;
}

function schemaFor(types: readonly [string, ...string[]]) {
  return z.object({
    activity_type: z
      .enum(types)
      .describe(
        'ASSIGN_DEVICES, UNASSIGN_DEVICES, ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE, UPDATE_MDM_MIGRATION_DEADLINE, CANCEL_MDM_MIGRATION or RELEASE_DEVICES (the last three and UNASSIGN are destructive).',
      ),
    serial_numbers: z.array(z.string().min(1)).min(1).describe('Device serial numbers.'),
    mdm_server_id: z
      .string()
      .min(1)
      .optional()
      .describe('Target MDM server id (from list_mdm_servers). Required for ASSIGN_* types.'),
    mdm_migration_deadline: z
      .string()
      .optional()
      .describe('ISO 8601 deadline, at most 90 days ahead. Required for *_DEADLINE types.'),
  });
}

function validateDeadline(value: string | undefined): string {
  if (!value)
    throw new ToolValidationError('mdm_migration_deadline is required for this activity_type');
  const ms = Date.parse(value);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(ms))
    throw new ToolValidationError('mdm_migration_deadline must be an ISO 8601 date-time');
  if (ms > Date.now() + MAX_DEADLINE_DAYS * 86_400_000)
    throw new ToolValidationError(
      `mdm_migration_deadline must be at most ${MAX_DEADLINE_DAYS} days in the future`,
    );
  return value;
}

function buildRequest(args: Args): RequestSpec {
  const type = args.activity_type;
  if (NEEDS_SERVER(type) && !args.mdm_server_id)
    throw new ToolValidationError(`mdm_server_id is required for ${type}`);
  const attributes: Record<string, unknown> = { activityType: type };
  if (NEEDS_DEADLINE(type)) {
    attributes.activityTypeMetadata = {
      mdmMigrationDeadlineDateTime: validateDeadline(args.mdm_migration_deadline),
    };
  }
  const relationships: Record<string, unknown> = {};
  if (args.mdm_server_id)
    relationships.mdmServer = { data: { type: 'mdmServers', id: args.mdm_server_id } };
  relationships.devices = {
    data: args.serial_numbers.map((id) => ({ type: 'orgDevices', id })),
  };
  return {
    method: 'POST',
    path: '/v1/orgDeviceActivities',
    body: { data: { type: 'orgDeviceActivities', attributes, relationships } },
  };
}

function makeTool(scopes: string[], types: readonly [string, ...string[]]): ToolDef<Args> {
  return {
    name: 'create_device_activity',
    description:
      'Assign, unassign or release devices, or manage MDM migration deadlines, via an org device activity. UNASSIGN_DEVICES, RELEASE_DEVICES and CANCEL_MDM_MIGRATION are destructive and need ABM_ALLOW_DESTRUCTIVE plus confirm: true.',
    kind: 'write',
    scopes,
    inputSchema: schemaFor(types) as unknown as z.ZodType<Args>,
    isDestructive: (args) => DESTRUCTIVE_TYPES.has(args.activity_type),
    describeEffect: (args) =>
      `${args.activity_type} will affect ${args.serial_numbers.length} device(s): ${args.serial_numbers.join(', ')}`,
    buildRequest,
  };
}

// Same tool name, one definition per scope (only one is ever registered).
export const deviceActivityWriteTools: ToolDef[] = [
  makeTool(['business.api'], ALL_TYPES),
  makeTool(['school.api'], SCHOOL_TYPES),
] as ToolDef[];
