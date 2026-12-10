import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';
import { BUSINESS, SCHOOL } from '../read/helpers.js';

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
const needsServer = (t: string) => t === 'ASSIGN_DEVICES' || t.startsWith('ASSIGN_DEVICES_');
const needsDeadline = (t: string) => t.endsWith('_DEADLINE');
const MAX_DEADLINE_DAYS = 90;
const DAY_MS = 86_400_000;

type Types = readonly [string, ...string[]];

/** The destructive members of the scope's types, as "A, B". */
const destructiveList = (types: Types) => types.filter((t) => DESTRUCTIVE_TYPES.has(t)).join(', ');

function fieldsFor(types: Types) {
  return {
    activity_type: z
      .enum(types)
      .describe(`One of ${types.join(', ')}. Destructive: ${destructiveList(types)}.`),
    serial_numbers: z.array(z.string().min(1)).min(1).describe('Device serial numbers.'),
    mdm_server_id: z
      .string()
      .min(1)
      .optional()
      .describe('Target MDM server id (from list_mdm_servers). Required for ASSIGN_* types.'),
  };
}

function deadlineSchemaFor(types: Types) {
  return z.object({
    ...fieldsFor(types),
    mdm_migration_deadline: z
      .string()
      .optional()
      .describe(
        `ISO 8601 date-time with a time zone (Z or +hh:mm), in the future and at most ${MAX_DEADLINE_DAYS} days ahead. Required for *_DEADLINE types.`,
      ),
  });
}

// The wider shape: scopes without *_DEADLINE types get a schema with no deadline argument.
type Args = z.infer<ReturnType<typeof deadlineSchemaFor>>;

function schemaFor(types: Types): z.ZodType<Args> {
  return types.some(needsDeadline) ? deadlineSchemaFor(types) : z.object(fieldsFor(types));
}

function validateDeadline(value: string | undefined): string {
  if (!value)
    throw new ToolValidationError('mdm_migration_deadline is required for this activity_type');
  const ms = Date.parse(value);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(ms))
    throw new ToolValidationError('mdm_migration_deadline must be an ISO 8601 date-time');
  // Without an offset Date.parse would silently use the server's local time zone.
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value))
    throw new ToolValidationError(
      'mdm_migration_deadline must include a time zone (Z or an offset like +02:00)',
    );
  const now = Date.now();
  if (ms <= now) throw new ToolValidationError('mdm_migration_deadline must be in the future');
  if (ms > now + MAX_DEADLINE_DAYS * DAY_MS)
    throw new ToolValidationError(
      `mdm_migration_deadline must be at most ${MAX_DEADLINE_DAYS} days in the future`,
    );
  return value;
}

function buildRequest(args: Args): RequestSpec {
  const type = args.activity_type;
  if (needsServer(type) && !args.mdm_server_id)
    throw new ToolValidationError(`mdm_server_id is required for ${type}`);
  const attributes: Record<string, unknown> = { activityType: type };
  if (needsDeadline(type)) {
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

function makeTool(scopes: string[], types: Types, summary: string): ToolDef<Args> {
  return {
    name: 'create_device_activity',
    description: `${summary} via an org device activity. Destructive types (need ABM_ALLOW_DESTRUCTIVE plus confirm: true): ${destructiveList(types)}.`,
    kind: 'write',
    scopes,
    inputSchema: schemaFor(types),
    isDestructive: (args) => DESTRUCTIVE_TYPES.has(args.activity_type),
    describeEffect: (args) =>
      `${args.activity_type} will affect ${args.serial_numbers.length} device(s): ${args.serial_numbers.join(', ')}`,
    buildRequest,
  };
}

// Same tool name, one definition per scope (only one is ever registered).
export const deviceActivityWriteTools: ToolDef[] = [
  makeTool(
    BUSINESS,
    ALL_TYPES,
    'Assign, unassign or release devices, or manage MDM migration deadlines,',
  ),
  makeTool(SCHOOL, SCHOOL_TYPES, 'Assign or unassign devices'),
];
