import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { z } from 'zod';
import { expandHome } from '../../config.js';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';
import { BUSINESS, enc } from '../read/helpers.js';

// Copied verbatim from docs/apple-api-reference.md (ConfigurationType).
const CONFIGURATION_TYPES = [
  'AIR_DROP',
  'AIR_PRINT',
  'APP_ACCESS',
  'APPLE_INTELLIGENCE_SIRI',
  'APPLICATION_LAYER_FIREWALL',
  'AUTHENTICATION_SCREEN_LOCK',
  'CERTIFICATE',
  'CONFERENCE_ROOM_DISPLAY',
  'CONTENT_CACHING',
  'CUSTOM_PROFILE',
  'CUSTOM_SETTING',
  'DATA_MANAGEMENT',
  'ENERGY_SAVER',
  'FILE_VAULT',
  'GATE_KEEPER',
  'ICLOUD',
  'LOGIN_WINDOW',
  'MEDIA_MANAGEMENT',
  'SOFTWARE_UPDATE',
  'VPN',
  'WEB_CLIP',
  'WEB_FILTER',
  'WIFI',
] as const;
const PLATFORMS = ['PLATFORM_MACOS', 'PLATFORM_IOS', 'PLATFORM_TVOS', 'PLATFORM_VISIONOS'] as const;
const PROFILE_TYPES = new Set<string>(['CUSTOM_SETTING', 'CUSTOM_PROFILE']);

const configurationId = z
  .string()
  .min(1)
  .describe('The configuration id (from list_configurations).');
const platforms = z
  .array(z.enum(PLATFORMS))
  .optional()
  .describe('Platforms the configuration applies to.');
const profileFields = {
  profile_path: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Path to a configuration profile (.mobileconfig / plist) file; read and base64-encoded.',
    ),
  profile_base64: z
    .string()
    .min(1)
    .optional()
    .describe('Base64-encoded profile content (alternative to profile_path; needs filename).'),
  filename: z
    .string()
    .min(1)
    .optional()
    .describe('Profile file name, e.g. Settings.mobileconfig (required with profile_base64).'),
};

interface ProfileArgs {
  profile_path?: string;
  profile_base64?: string;
  filename?: string;
}

/** Resolves the profile inputs to Apple's customSettingsValues, or undefined when none given. */
function customSettings(args: ProfileArgs): Record<string, string> | undefined {
  const { profile_path: filePath, profile_base64: inline } = args;
  if (filePath !== undefined && inline !== undefined) {
    throw new ToolValidationError('Provide either profile_path or profile_base64, not both');
  }
  if (filePath !== undefined) {
    const resolved = expandHome(filePath);
    let content: Buffer;
    try {
      content = readFileSync(resolved);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      throw new ToolValidationError(`Cannot read profile_path ${resolved}: ${reason}`);
    }
    return {
      configurationProfile: content.toString('base64'),
      filename: args.filename ?? basename(resolved),
    };
  }
  if (inline !== undefined) {
    if (!args.filename) throw new ToolValidationError('filename is required with profile_base64');
    return { configurationProfile: inline, filename: args.filename };
  }
  if (args.filename !== undefined) {
    throw new ToolValidationError('filename needs profile_path or profile_base64');
  }
  return undefined;
}

interface CreateArgs extends ProfileArgs {
  name: string;
  type: (typeof CONFIGURATION_TYPES)[number];
  platforms?: (typeof PLATFORMS)[number][];
}

const createConfiguration: ToolDef<CreateArgs> = {
  name: 'create_configuration',
  description:
    'Create a configuration. CUSTOM_SETTING and CUSTOM_PROFILE require a profile (profile_path, or profile_base64 + filename); other types accept one optionally.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    name: z.string().min(1).describe('Configuration name.'),
    type: z.enum(CONFIGURATION_TYPES).describe('Configuration type.'),
    platforms,
    ...profileFields,
  }),
  buildRequest(args): RequestSpec {
    const settings = customSettings(args);
    if (PROFILE_TYPES.has(args.type) && !settings) {
      throw new ToolValidationError(`A profile is required for type ${args.type}`);
    }
    const attributes: Record<string, unknown> = { name: args.name, type: args.type };
    if (args.platforms) attributes.configuredForPlatforms = args.platforms;
    if (settings) attributes.customSettingsValues = settings;
    return {
      method: 'POST',
      path: '/v1/configurations',
      body: { data: { type: 'configurations', attributes } },
    };
  },
};

interface UpdateArgs extends ProfileArgs {
  configuration_id: string;
  name?: string;
  platforms?: (typeof PLATFORMS)[number][];
}

const updateConfiguration: ToolDef<UpdateArgs> = {
  name: 'update_configuration',
  description:
    'Update a configuration: rename it, change its platforms, or replace its profile (profile_path, or profile_base64 + filename). Only given fields change.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    configuration_id: configurationId,
    name: z.string().min(1).optional().describe('New name.'),
    platforms,
    ...profileFields,
  }),
  buildRequest(args): RequestSpec {
    const settings = customSettings(args);
    const attributes: Record<string, unknown> = {};
    if (args.name !== undefined) attributes.name = args.name;
    if (args.platforms) attributes.configuredForPlatforms = args.platforms;
    if (settings) attributes.customSettingsValues = settings;
    if (!Object.keys(attributes).length) {
      throw new ToolValidationError('Provide at least one of name, platforms or a profile');
    }
    return {
      method: 'PATCH',
      path: `/v1/configurations/${enc(args.configuration_id)}`,
      body: { data: { type: 'configurations', id: args.configuration_id, attributes } },
    };
  },
};

const deleteConfiguration: ToolDef<{ configuration_id: string }> = {
  name: 'delete_configuration',
  description:
    'Delete a configuration. Destructive: needs ABM_ALLOW_DESTRUCTIVE and confirm: true.',
  kind: 'destructive',
  scopes: BUSINESS,
  inputSchema: z.object({ configuration_id: configurationId }),
  describeEffect: (a) =>
    `delete_configuration will permanently delete configuration ${a.configuration_id}`,
  buildRequest: (a) => ({
    method: 'DELETE',
    path: `/v1/configurations/${enc(a.configuration_id)}`,
  }),
};

export const configurationWriteTools: ToolDef[] = [
  createConfiguration,
  updateConfiguration,
  deleteConfiguration,
] as ToolDef[];
