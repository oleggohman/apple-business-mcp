import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ToolDef } from '../../src/tools/types.js';

type Def = ToolDef<{ id: string }>;
const check = (def: Def): Def => def;

const base = {
  name: 'x',
  description: 'd',
  scopes: ['business.api'],
  inputSchema: z.object({ id: z.string() }),
};
const request = { method: 'POST', path: '/v1/x' } as const;
const mixedWithoutEffect = {
  ...base,
  kind: 'write' as const,
  buildRequest: () => request,
  isDestructive: () => true,
};

// Compile-time contract of ToolDef; `npm run typecheck` fails when it is not enforced.
describe('ToolDef discriminated union', () => {
  it('accepts well-formed definitions', () => {
    const defs: Def[] = [
      check({ ...base, kind: 'read', handler: async () => ({}) }),
      check({ ...base, kind: 'write', buildRequest: () => request }),
      check({
        ...base,
        kind: 'write',
        buildRequest: () => request,
        isDestructive: () => true,
        describeEffect: () => 'effect',
      }),
      check({
        ...base,
        kind: 'destructive',
        buildRequest: () => request,
        describeEffect: () => 'e',
      }),
    ];
    expect(defs).toHaveLength(4);
  });

  it('rejects malformed definitions at compile time', () => {
    const attempts = [
      // @ts-expect-error read tools require a handler
      () => check({ ...base, kind: 'read' }),
      // @ts-expect-error write tools require buildRequest
      () => check({ ...base, kind: 'write' }),
      // @ts-expect-error destructive tools require buildRequest
      () => check({ ...base, kind: 'destructive', describeEffect: () => 'e' }),
      // @ts-expect-error destructive tools require describeEffect
      () => check({ ...base, kind: 'destructive', buildRequest: () => request }),
      // @ts-expect-error tools with isDestructive require describeEffect
      () => check(mixedWithoutEffect),
    ];
    expect(attempts).toHaveLength(5);
  });
});
