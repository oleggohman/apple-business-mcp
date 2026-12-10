import { deviceReadTools } from './read/devices.js';
import type { ToolDef } from './types.js';

/** Every tool definition; the per-domain modules are added task by task. */
export const ALL_TOOLS: ToolDef[] = [...deviceReadTools];
