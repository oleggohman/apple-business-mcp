import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { z } from 'zod';
import { expandHome } from '../../config.js';
import { ToolValidationError } from '../../errors.js';
import type { RequestSpec, ToolDef } from '../types.js';
import { BUSINESS, enc } from '../read/helpers.js';

// Copied verbatim from docs/apple-api-reference.md (MdmServerProductFamily).
const PRODUCT_FAMILIES = ['APPLE_TV', 'IPAD', 'IPHONE', 'IPOD', 'MAC', 'VISION', 'WATCH'] as const;

const mdmServerId = z.string().min(1).describe('The MDM server id (from list_mdm_servers).');
const disownFlag = z
  .boolean()
  .optional()
  .describe('Whether devices assigned to this server may be disowned by the MDM server.');
const certificateFields = {
  certificate_path: z
    .string()
    .min(1)
    .optional()
    .describe('Path to the MDM server public key certificate file; read and base64-encoded.'),
  certificate_base64: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Base64-encoded certificate (alternative to certificate_path; needs certificate_name).',
    ),
  certificate_name: z
    .string()
    .min(1)
    .optional()
    .describe('Certificate file name (required with certificate_base64).'),
};

interface CertificateArgs {
  certificate_path?: string;
  certificate_base64?: string;
  certificate_name?: string;
}

/** Resolves the certificate inputs to Apple's MdmServerCertificate, or undefined when none given. */
function serverCertificate(args: CertificateArgs): { name: string; data: string } | undefined {
  const { certificate_path: filePath, certificate_base64: inline } = args;
  if (filePath !== undefined && inline !== undefined) {
    throw new ToolValidationError(
      'Provide either certificate_path or certificate_base64, not both',
    );
  }
  if (filePath !== undefined) {
    const resolved = expandHome(filePath);
    let content: Buffer;
    try {
      content = readFileSync(resolved);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      throw new ToolValidationError(`Cannot read certificate_path ${resolved}: ${reason}`);
    }
    return {
      name: args.certificate_name ?? basename(resolved),
      data: content.toString('base64'),
    };
  }
  if (inline !== undefined) {
    if (!args.certificate_name) {
      throw new ToolValidationError('certificate_name is required with certificate_base64');
    }
    return { name: args.certificate_name, data: inline };
  }
  if (args.certificate_name !== undefined) {
    throw new ToolValidationError('certificate_name needs certificate_path or certificate_base64');
  }
  return undefined;
}

interface CreateArgs extends CertificateArgs {
  server_name: string;
  enable_mdm_disown_flag?: boolean;
}

const createMdmServer: ToolDef<CreateArgs> = {
  name: 'create_mdm_server',
  description:
    'Create a device management service (MDM server). Needs the server public key certificate: certificate_path, or certificate_base64 + certificate_name.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    server_name: z.string().min(1).describe('Name of the MDM server.'),
    enable_mdm_disown_flag: disownFlag,
    ...certificateFields,
  }),
  buildRequest(args): RequestSpec {
    const certificate = serverCertificate(args);
    if (!certificate) {
      throw new ToolValidationError(
        'A certificate is required: certificate_path, or certificate_base64 + certificate_name',
      );
    }
    const attributes: Record<string, unknown> = {
      serverName: args.server_name,
      serverCertificate: certificate,
    };
    if (args.enable_mdm_disown_flag !== undefined) {
      attributes.enableMdmDisownFlag = args.enable_mdm_disown_flag;
    }
    return {
      method: 'POST',
      path: '/v1/mdmServers',
      body: { data: { type: 'mdmServers', attributes } },
    };
  },
};

interface UpdateArgs extends CertificateArgs {
  mdm_server_id: string;
  server_name?: string;
  default_product_families?: (typeof PRODUCT_FAMILIES)[number][];
  enable_mdm_disown_flag?: boolean;
}

const updateMdmServer: ToolDef<UpdateArgs> = {
  name: 'update_mdm_server',
  description:
    'Update a device management service: rename it, change default product families, the disown flag, or replace its certificate. Only given fields change.',
  kind: 'write',
  scopes: BUSINESS,
  inputSchema: z.object({
    mdm_server_id: mdmServerId,
    server_name: z.string().min(1).optional().describe('New name.'),
    default_product_families: z
      .array(z.enum(PRODUCT_FAMILIES))
      .optional()
      .describe('Product families assigned to this server by default.'),
    enable_mdm_disown_flag: disownFlag,
    ...certificateFields,
  }),
  buildRequest(args): RequestSpec {
    const certificate = serverCertificate(args);
    const attributes: Record<string, unknown> = {};
    if (args.server_name !== undefined) attributes.serverName = args.server_name;
    if (args.default_product_families) {
      attributes.defaultProductFamilies = args.default_product_families;
    }
    if (args.enable_mdm_disown_flag !== undefined) {
      attributes.enableMdmDisownFlag = args.enable_mdm_disown_flag;
    }
    if (certificate) attributes.serverCertificate = certificate;
    if (!Object.keys(attributes).length) {
      throw new ToolValidationError(
        'Provide at least one of server_name, default_product_families, enable_mdm_disown_flag or a certificate',
      );
    }
    return {
      method: 'PATCH',
      path: `/v1/mdmServers/${enc(args.mdm_server_id)}`,
      body: { data: { type: 'mdmServers', id: args.mdm_server_id, attributes } },
    };
  },
};

const deleteMdmServer: ToolDef<{ mdm_server_id: string }> = {
  name: 'delete_mdm_server',
  description:
    'Delete a device management service. Destructive: needs ABM_ALLOW_DESTRUCTIVE and confirm: true.',
  kind: 'destructive',
  scopes: BUSINESS,
  inputSchema: z.object({ mdm_server_id: mdmServerId }),
  describeEffect: (a) => `delete_mdm_server will permanently delete MDM server ${a.mdm_server_id}`,
  buildRequest: (a) => ({
    method: 'DELETE',
    path: `/v1/mdmServers/${enc(a.mdm_server_id)}`,
  }),
};

export const mdmServerWriteTools: ToolDef[] = [
  createMdmServer,
  updateMdmServer,
  deleteMdmServer,
] as ToolDef[];
