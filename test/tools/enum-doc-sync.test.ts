import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { connect, runtimeOptions } from '../helpers/mcp.js';

const doc = readFileSync(new URL('../../docs/apple-api-reference.md', import.meta.url), 'utf8');

/** Values of one entry in the "## Enums" section of the API reference. */
function docEnum(name: string): string[] {
  const section = doc.slice(doc.indexOf('\n## Enums'), doc.indexOf('\n## Write request bodies'));
  const line = section.split('\n').find((l) => l.startsWith(`- **${name}**:`)) ?? '';
  return [...line.slice(line.indexOf(':')).matchAll(/`([A-Z0-9_]+)`/g)].map((m) => m[1] as string);
}

type Prop = { enum?: string[]; items?: { enum?: string[] } };

describe('enum constants', () => {
  it.each([
    ['WebhookEventType', 'create_webhook', 'event_types'],
    ['WebhookEventType', 'update_webhook', 'event_types'],
    ['MdmServerProductFamily', 'update_mdm_server', 'default_product_families'],
    ['OrgDeviceActivityType', 'create_device_activity', 'activity_type'],
    ['ConfigurationPlatform', 'create_configuration', 'platforms'],
    ['ConfigurationPlatform', 'update_configuration', 'platforms'],
    ['ConfigurationType', 'create_configuration', 'type'],
    ['MdmCommandType', 'execute_mdm_command', 'command_type'],
  ])('%s matches docs/apple-api-reference.md in %s.%s', async (name, tool, arg) => {
    const mcp = await connect(
      ALL_TOOLS,
      runtimeOptions({ allowWrites: true, allowDestructive: true }),
      () => {
        throw new Error('no client expected');
      },
    );
    const listed = (await mcp.client.listTools()).tools.find((t) => t.name === tool);
    await mcp.close();
    const prop = (listed?.inputSchema.properties as Record<string, Prop> | undefined)?.[arg];
    const values = prop?.enum ?? prop?.items?.enum;
    const expected = docEnum(name);
    expect(expected.length).toBeGreaterThan(0);
    expect(values).toEqual(expected);
  });
});
