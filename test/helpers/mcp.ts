import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ABMClient } from '../../src/client.js';
import type { RuntimeOptions } from '../../src/config.js';
import { registerTools } from '../../src/tools/register.js';
import type { ToolDef } from '../../src/tools/types.js';

export function runtimeOptions(over: Partial<RuntimeOptions> = {}): RuntimeOptions {
  return {
    scope: 'business.api',
    host: 'https://api-business.apple.com',
    allowWrites: false,
    allowDestructive: false,
    ...over,
  };
}

/** Registers defs on a fresh server and returns a connected in-memory client. */
export async function connect(
  defs: ToolDef[],
  options: RuntimeOptions,
  clientFactory: () => ABMClient | Promise<ABMClient>,
) {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTools(server, defs, options, clientFactory);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    async names(): Promise<string[]> {
      return (await client.listTools()).tools.map((t) => t.name).sort();
    },
    /** Calls a tool; returns the isError flag and the parsed JSON text. */
    async call(name: string, args: Record<string, unknown> = {}) {
      const res = (await client.callTool({ name, arguments: args })) as {
        isError?: boolean;
        content: { type: string; text: string }[];
      };
      return { isError: res.isError === true, json: JSON.parse(res.content[0]?.text ?? 'null') };
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
