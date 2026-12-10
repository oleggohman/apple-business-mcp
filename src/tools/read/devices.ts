import { z } from 'zod';
import type { ToolDef } from '../types.js';
import {
  MDM_DEVICE_FILTER_KEYS,
  ORG_DEVICE_FILTER_KEYS,
  filterQuery,
  filtersSchema,
} from './filters.js';

const BOTH = ['business.api', 'school.api'];
const BUSINESS = ['business.api'];

const enc = encodeURIComponent;

const limitSchema = (def: number, what: string) =>
  z
    .number()
    .int()
    .min(0)
    .default(def)
    .describe(`Max ${what} to return (0 = all${def === 0 ? ', the default' : ''}).`);

const serialSchema = z.object({
  serial_number: z.string().min(1).describe('Device serial number (the orgDevice id).'),
});
const serverIdSchema = z.object({
  server_id: z.string().min(1).describe('The MDM server id (from list_mdm_servers).'),
});

/** Simple GET returning the raw Apple response. */
function getTool<A>(
  def: Pick<ToolDef<A>, 'name' | 'description' | 'inputSchema'> & { scopes?: string[] },
  path: (args: A) => string,
): ToolDef<A> {
  return {
    kind: 'read',
    scopes: BOTH,
    ...def,
    handler: (args, client) => client.request('GET', path(args)),
  };
}

const listMdmServers: ToolDef<Record<string, never>> = {
  name: 'list_mdm_servers',
  description:
    "List all MDM servers defined in the organization. Returns each server's id, name, type and timestamps; use the id with list_devices_for_mdm_server.",
  kind: 'read',
  scopes: BOTH,
  inputSchema: z.object({}),
  handler: async (_args, client) => ({
    mdmServers: await client.getPaginated('/v1/mdmServers', {}, 0),
  }),
};

const listDevicesForMdmServer: ToolDef<{ server_id: string; limit: number }> = {
  name: 'list_devices_for_mdm_server',
  description:
    'List the device ids/serials currently assigned to an MDM server (device linkages: type + id). The efficient way to resolve device-to-server assignments in bulk.',
  kind: 'read',
  scopes: BOTH,
  inputSchema: serverIdSchema.extend({ limit: limitSchema(200, 'devices') }),
  handler: async (args, client) => ({
    serverId: args.server_id,
    devices: await client.getPaginated(
      `/v1/mdmServers/${enc(args.server_id)}/relationships/devices`,
      {},
      args.limit,
    ),
  }),
};

const listOrgDevices: ToolDef<{ limit: number; filters?: Record<string, string> }> = {
  name: 'list_org_devices',
  description:
    'List organization devices enrolled via Automated Device Enrollment (serialNumber, partNumber, ...). Supports filters (e.g. serialNumber, productFamily, status, addedToOrgDateTime[GTE]). For large fleets keep limit modest.',
  kind: 'read',
  scopes: BOTH,
  inputSchema: z.object({
    limit: limitSchema(100, 'devices'),
    filters: filtersSchema(ORG_DEVICE_FILTER_KEYS),
  }),
  handler: async (args, client) => ({
    devices: await client.getPaginated('/v1/orgDevices', filterQuery(args.filters), args.limit),
  }),
};

const listMdmEnrolledDevices: ToolDef<{ limit: number; filters?: Record<string, string> }> = {
  name: 'list_mdm_enrolled_devices',
  description:
    'List devices enrolled in Apple device management services (mdmDevices): the MDM-enrollment view of the fleet, distinct from list_org_devices. Supports filters (e.g. platform, osVersion[LT], isSupervised, lastCheckIn[GTE]).',
  kind: 'read',
  scopes: BUSINESS,
  inputSchema: z.object({
    limit: limitSchema(100, 'devices'),
    filters: filtersSchema(MDM_DEVICE_FILTER_KEYS),
  }),
  handler: async (args, client) => ({
    mdmDevices: await client.getPaginated('/v1/mdmDevices', filterQuery(args.filters), args.limit),
  }),
};

export const deviceReadTools: ToolDef[] = [
  listMdmServers,
  getTool(
    {
      name: 'get_mdm_server',
      description: 'Get details for a single MDM server by its id.',
      inputSchema: serverIdSchema,
    },
    (a) => `/v1/mdmServers/${enc(a.server_id)}`,
  ),
  listDevicesForMdmServer,
  listOrgDevices,
  getTool(
    {
      name: 'get_org_device',
      description:
        'Get full details for one device by serial number (os, deviceFamily, status, color, MAC addresses where available).',
      inputSchema: serialSchema,
    },
    (a) => `/v1/orgDevices/${enc(a.serial_number)}`,
  ),
  getTool(
    {
      name: 'get_device_assigned_server',
      description: 'Get the MDM server a device is currently assigned to, if any.',
      inputSchema: serialSchema,
    },
    (a) => `/v1/orgDevices/${enc(a.serial_number)}/assignedServer`,
  ),
  getTool(
    {
      name: 'get_device_assigned_server_id',
      description:
        'Get just the assigned MDM server id (linkage) for a device; lighter than get_device_assigned_server.',
      inputSchema: serialSchema,
    },
    (a) => `/v1/orgDevices/${enc(a.serial_number)}/relationships/assignedServer`,
  ),
  getTool(
    {
      name: 'get_device_applecare_coverage',
      description:
        'Get AppleCare coverage details for a single device. Apple exposes one serial per call, so avoid tight loops over a large fleet.',
      inputSchema: serialSchema,
    },
    (a) => `/v1/orgDevices/${enc(a.serial_number)}/appleCareCoverage`,
  ),
  getTool(
    {
      name: 'get_device_activation_lock_status',
      description: 'Get the Activation Lock status for a device by serial number.',
      inputSchema: serialSchema,
    },
    (a) => `/v1/orgDevices/${enc(a.serial_number)}/activationLockStatus`,
  ),
  getTool(
    {
      name: 'get_device_activity',
      description:
        'Check the status of a device-management activity (e.g. an assignment job) by its orgDeviceActivity id.',
      inputSchema: z.object({
        activity_id: z.string().min(1).describe('The orgDeviceActivity id to check.'),
      }),
    },
    (a) => `/v1/orgDeviceActivities/${enc(a.activity_id)}`,
  ),
  listMdmEnrolledDevices,
  getTool(
    {
      name: 'get_mdm_enrolled_device_details',
      description: 'Get details for one MDM-enrolled device (mdmDevices/{id}/details).',
      scopes: BUSINESS,
      inputSchema: z.object({
        device_id: z.string().min(1).describe('The mdmDevice id (from list_mdm_enrolled_devices).'),
      }),
    },
    (a) => `/v1/mdmDevices/${enc(a.device_id)}/details`,
  ),
  getTool(
    {
      name: 'get_mdm_command_execution',
      description:
        'Get the status of a device management command execution (as returned by execute_mdm_command).',
      scopes: BUSINESS,
      inputSchema: z.object({
        command_execution_id: z.string().min(1).describe('The mdmCommandExecution id.'),
      }),
    },
    (a) => `/v1/mdmCommandExecutions/${enc(a.command_execution_id)}`,
  ),
] as ToolDef[];
