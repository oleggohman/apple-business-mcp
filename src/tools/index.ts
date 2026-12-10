import { blueprintReadTools } from './read/blueprints.js';
import { catalogReadTools } from './read/catalog.js';
import { deviceReadTools } from './read/devices.js';
import { identityReadTools } from './read/identity.js';
import { webhookReadTools } from './read/webhooks.js';
import { blueprintWriteTools } from './write/blueprints.js';
import { configurationWriteTools } from './write/configurations.js';
import { deviceActivityWriteTools } from './write/deviceActivities.js';
import { mdmCommandWriteTools } from './write/mdmCommands.js';
import { mdmServerWriteTools } from './write/mdmServers.js';
import { webhookWriteTools } from './write/webhooks.js';
import type { ToolDef } from './types.js';

/** Every tool definition; the per-domain modules are added task by task. */
export const ALL_TOOLS: ToolDef[] = [
  ...deviceReadTools,
  ...blueprintReadTools,
  ...catalogReadTools,
  ...identityReadTools,
  ...webhookReadTools,
  ...deviceActivityWriteTools,
  ...mdmCommandWriteTools,
  ...blueprintWriteTools,
  ...configurationWriteTools,
  ...mdmServerWriteTools,
  ...webhookWriteTools,
];
