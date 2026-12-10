#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { errorMessage } from './errors.js';
import { createServer } from './server.js';

async function main(): Promise<void> {
  // ABM_ENV_FILE (optional) is resolved inside createServer via the config layer.
  const server = createServer(process.env);
  await server.connect(new StdioServerTransport());
}

main().catch((e: unknown) => {
  // stdout is the protocol channel; report on stderr only.
  console.error(`abm-mcp failed to start: ${errorMessage(e)}`);
  process.exit(1);
});
