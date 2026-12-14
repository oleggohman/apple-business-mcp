import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ALL_TOOLS } from '../src/tools/index.js';
import { pkg, ROOT } from './helpers/manifests.js';

const SKILL_REL = 'skills/apple-business/SKILL.md';

/** Reads the skill file; fails the calling test with a clear message when it is missing. */
function readSkill(): string {
  const path = join(ROOT, SKILL_REL);
  if (!existsSync(path)) throw new Error(`${SKILL_REL} does not exist`);
  return readFileSync(path, 'utf8');
}

/** Extracts a frontmatter field (single-line value) without a YAML dependency. */
function frontmatter(text: string, key: string): string | undefined {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const m = new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(block);
  return m?.[1]?.trim();
}

const backticked = (text: string): string[] =>
  [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1] ?? '');

/** Every identifier-like word inside a bold (`**...**`) span of a table row (the write-tool legend). */
const boldWords = (text: string): Set<string> =>
  new Set(
    text
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .flatMap((line) => [...line.matchAll(/\*\*([^*]+)\*\*/g)])
      .flatMap((m) => (m[1] ?? '').split(/[^A-Za-z0-9_]+/)),
  );

describe('apple-business skill frontmatter', () => {
  it('has the expected name', () => {
    expect(frontmatter(readSkill(), 'name')).toBe('apple-business');
  });

  it('has a "Use when" description of at most 1024 characters', () => {
    const description = frontmatter(readSkill(), 'description') ?? '';
    expect(description.startsWith('Use when')).toBe(true);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it('has a quoted version equal to package.json', () => {
    const version = frontmatter(readSkill(), 'version');
    expect([`'${pkg.version}'`, `"${pkg.version}"`]).toContain(version);
  });
});

describe('apple-business skill tool references', () => {
  const names = new Set(ALL_TOOLS.map((t) => t.name));
  const toolLike = /^(list|get|create|update|delete|add|remove|execute|ping|redeliver)_[a-z_]+$/;

  it('mentions only tools that exist', () => {
    const unknown = backticked(readSkill()).filter((t) => toolLike.test(t) && !names.has(t));
    expect(unknown).toEqual([]);
  });

  it('covers every write and destructive tool', () => {
    const mentioned = new Set(backticked(readSkill()));
    const missing = ALL_TOOLS.filter((t) => t.kind !== 'read' && !mentioned.has(t.name)).map(
      (t) => t.name,
    );
    expect(missing).toEqual([]);
  });
});

describe('apple-business skill destructive marking', () => {
  // Mixed tools: the argument whose value decides whether a call is destructive.
  const TYPE_ARG: Record<string, string> = {
    create_device_activity: 'activity_type',
    execute_mdm_command: 'command_type',
  };
  const business = ALL_TOOLS.filter((t) => t.scopes.includes('business.api'));

  /** Splits the enum values of a mixed tool's type argument by `isDestructive`. */
  function typesOf(name: string) {
    const def = business.find((t) => t.name === name);
    if (def?.kind !== 'write' || def.isDestructive === undefined)
      throw new Error(`${name} is not a mixed tool`);
    const arg = TYPE_ARG[name] ?? '';
    const schema = z.toJSONSchema(def.inputSchema, { io: 'input' });
    const values = (schema.properties as Record<string, { enum?: string[] }>)[arg]?.enum ?? [];
    const destructive = values.filter((v) => def.isDestructive({ [arg]: v }));
    return { destructive, plain: values.filter((v) => !destructive.includes(v)) };
  }

  it('knows the type argument of every mixed tool', () => {
    const mixed = business.filter((t) => t.kind === 'write' && t.isDestructive !== undefined);
    expect(mixed.map((t) => t.name).sort()).toEqual(Object.keys(TYPE_ARG).sort());
  });

  it('marks exactly the destructive tools in bold', () => {
    const bold = boldWords(readSkill());
    const destructive = ALL_TOOLS.filter((t) => t.kind === 'destructive').map((t) => t.name);
    const others = ALL_TOOLS.filter((t) => t.kind !== 'destructive').map((t) => t.name);
    expect(destructive.length).toBeGreaterThan(0);
    expect(destructive.filter((n) => !bold.has(n))).toEqual([]);
    expect(others.filter((n) => bold.has(n))).toEqual([]);
  });

  it.each(Object.keys(TYPE_ARG))('marks exactly the destructive %s types in bold', (name) => {
    const bold = boldWords(readSkill());
    const { destructive, plain } = typesOf(name);
    expect(destructive.length).toBeGreaterThan(0);
    expect(plain.length).toBeGreaterThan(0);
    expect(destructive.filter((v) => !bold.has(v))).toEqual([]);
    expect(plain.filter((v) => bold.has(v))).toEqual([]);
  });
});
