import { z } from 'zod';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';

const COMMAND_TYPES = [
  'DEVICE_LOCK',
  'ERASE_DEVICE',
  'CLEAR_PASSCODE',
  'SET_RECOVERY_LOCK',
  'ROTATE_FILE_VAULT_KEY',
  'SET_FIRMWARE_PASSWORD',
  'ENABLE_LOST_MODE',
  'DISABLE_LOST_MODE',
  'PLAY_LOST_MODE_SOUND',
] as const;

const DESTRUCTIVE_TYPES = new Set<string>([
  'ERASE_DEVICE',
  'CLEAR_PASSCODE',
  'SET_FIRMWARE_PASSWORD',
  'SET_RECOVERY_LOCK',
  'DEVICE_LOCK',
  'ENABLE_LOST_MODE',
  'ROTATE_FILE_VAULT_KEY',
]);

const MAX_TARGETS = 100;

// Tool argument -> Apple commandParam key.
const PARAM_KEYS = {
  message: 'message',
  phone_number: 'phoneNumber',
  footnote: 'footnote',
  new_password: 'newPassword',
  current_password: 'currentPassword',
  password: 'password',
  preserve_data_plan: 'preserveDataPlan',
  disallow_proximity_setup: 'disallowProximitySetup',
  key_type: 'keyType',
} as const;
type ParamArg = keyof typeof PARAM_KEYS;

// Parameters Apple documents per command type; anything else is rejected.
const APPLICABLE: Record<string, readonly ParamArg[]> = {
  DEVICE_LOCK: ['message', 'phone_number'],
  ERASE_DEVICE: ['preserve_data_plan', 'disallow_proximity_setup'],
  CLEAR_PASSCODE: [],
  SET_RECOVERY_LOCK: ['new_password', 'current_password'],
  ROTATE_FILE_VAULT_KEY: ['key_type'],
  SET_FIRMWARE_PASSWORD: ['new_password', 'current_password', 'password'],
  ENABLE_LOST_MODE: ['message', 'phone_number', 'footnote'],
  DISABLE_LOST_MODE: [],
  PLAY_LOST_MODE_SOUND: [],
};

interface Args {
  command_type: (typeof COMMAND_TYPES)[number];
  serial_numbers: string[];
  channel: string;
  message?: string;
  phone_number?: string;
  footnote?: string;
  new_password?: string;
  current_password?: string;
  password?: string;
  preserve_data_plan?: boolean;
  disallow_proximity_setup?: boolean;
  key_type?: string;
}

const inputSchema = z.object({
  command_type: z
    .enum(COMMAND_TYPES)
    .describe(
      'DEVICE_LOCK, ERASE_DEVICE, CLEAR_PASSCODE, SET_RECOVERY_LOCK, ROTATE_FILE_VAULT_KEY, SET_FIRMWARE_PASSWORD, ENABLE_LOST_MODE, DISABLE_LOST_MODE or PLAY_LOST_MODE_SOUND. All except DISABLE_LOST_MODE and PLAY_LOST_MODE_SOUND are destructive.',
    ),
  serial_numbers: z
    .array(z.string().min(1))
    .min(1)
    .max(MAX_TARGETS)
    .describe(`Target device serial numbers (1 to ${MAX_TARGETS}).`),
  channel: z.string().min(1).default('DEVICE').describe('Command channel (default DEVICE).'),
  message: z
    .string()
    .optional()
    .describe(
      'Lock Screen message. DEVICE_LOCK, ENABLE_LOST_MODE (needs message or phone_number).',
    ),
  phone_number: z
    .string()
    .optional()
    .describe('Lock Screen phone number. DEVICE_LOCK, ENABLE_LOST_MODE.'),
  footnote: z.string().optional().describe('Lock Screen footnote. ENABLE_LOST_MODE.'),
  new_password: z
    .string()
    .optional()
    .describe('New password. Required for SET_RECOVERY_LOCK and SET_FIRMWARE_PASSWORD.'),
  current_password: z
    .string()
    .optional()
    .describe('Current password if one is set. SET_RECOVERY_LOCK, SET_FIRMWARE_PASSWORD.'),
  password: z.string().optional().describe('Password value. SET_FIRMWARE_PASSWORD.'),
  preserve_data_plan: z
    .boolean()
    .optional()
    .describe('Keep the cellular data plan when erasing. ERASE_DEVICE.'),
  disallow_proximity_setup: z
    .boolean()
    .optional()
    .describe('Prevent proximity setup after erase. ERASE_DEVICE.'),
  key_type: z.string().optional().describe('FileVault key type to rotate. ROTATE_FILE_VAULT_KEY.'),
});

function buildRequest(args: Args): RequestSpec {
  const type = args.command_type;
  const allowed = APPLICABLE[type] ?? [];
  const commandParam: Record<string, unknown> = {};
  for (const arg of Object.keys(PARAM_KEYS) as ParamArg[]) {
    const value = args[arg];
    if (value === undefined) continue;
    if (!allowed.includes(arg))
      throw new ToolValidationError(`${arg} is not applicable to ${type}`);
    commandParam[PARAM_KEYS[arg]] = value;
  }
  if (type === 'ENABLE_LOST_MODE' && !args.message && !args.phone_number)
    throw new ToolValidationError('ENABLE_LOST_MODE requires message or phone_number');
  if ((type === 'SET_RECOVERY_LOCK' || type === 'SET_FIRMWARE_PASSWORD') && !args.new_password)
    throw new ToolValidationError(`new_password is required for ${type}`);
  const attributes: Record<string, unknown> = {
    commandType: type,
    channel: args.channel,
    targets: args.serial_numbers.map((serialNumber) => ({ serialNumber })),
  };
  if (Object.keys(commandParam).length > 0) attributes.commandParam = commandParam;
  return {
    method: 'POST',
    path: '/v1/mdmCommandExecutions',
    body: { data: { type: 'mdmCommandExecutions', attributes } },
  };
}

const executeMdmCommand: ToolDef<Args> = {
  name: 'execute_mdm_command',
  description:
    'Send a device management command (lock, erase, passcode clear, recovery lock, firmware password, FileVault key rotation, Lost Mode) to up to 100 devices. Everything except DISABLE_LOST_MODE and PLAY_LOST_MODE_SOUND is destructive and needs ABM_ALLOW_DESTRUCTIVE plus confirm: true. A device in Lost Mode rejects other commands (Apple error 12078).',
  kind: 'write',
  scopes: ['business.api'],
  inputSchema: inputSchema as unknown as z.ZodType<Args>,
  isDestructive: (args) => DESTRUCTIVE_TYPES.has(args.command_type),
  describeEffect: (args) =>
    `${args.command_type} will be sent to ${args.serial_numbers.length} device(s): ${args.serial_numbers.join(', ')}`,
  buildRequest,
};

export const mdmCommandWriteTools: ToolDef[] = [executeMdmCommand as ToolDef];
