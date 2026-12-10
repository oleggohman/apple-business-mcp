import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packExtension } from '@anthropic-ai/mcpb';
import { errorMessage } from '../src/errors.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Source of the bundle manifest, relative to the root. */
export const MANIFEST_SRC = 'mcpb/manifest.json';
/** Bundled server entry point, relative to the root (same path inside the bundle). */
export const ENTRY_SRC = 'dist/index.js';
/** Prefix of the staging dir created in the OS temp dir while packing. */
export const STAGING_PREFIX = 'abm-mcpb-';

/** Allow-list of copied bundle contents (source path relative to root -> path in the bundle). */
export const BUNDLE_FILES: readonly (readonly [string, string])[] = [
  [MANIFEST_SRC, 'manifest.json'],
  [ENTRY_SRC, ENTRY_SRC],
  ['LICENSE', 'LICENSE'],
  ['THIRD_PARTY_NOTICES', 'THIRD_PARTY_NOTICES'],
  ['README.md', 'README.md'],
];

/**
 * Generated package.json of the bundle. dist/index.js is ESM; without "type": "module" Node
 * loads it as CommonJS and only recovers through module-syntax detection (Node 20.19+ / 22.7+).
 */
export const BUNDLE_PACKAGE_JSON = '{ "type": "module" }\n';

export interface PackMcpbOptions {
  outDir: string;
  root?: string;
}

/** Packs the Claude Desktop bundle and returns the path of the written .mcpb file. */
export async function packMcpb({ outDir, root = ROOT }: PackMcpbOptions): Promise<string> {
  // Check up front for a clearer error than a copyFileSync ENOENT.
  for (const [src] of BUNDLE_FILES) {
    if (!existsSync(join(root, src))) {
      const hint = src === ENTRY_SRC ? ' (run npm run build first)' : '';
      throw new Error(`Cannot pack the .mcpb bundle: ${src} is missing${hint}`);
    }
  }
  const { name, version } = JSON.parse(readFileSync(join(root, MANIFEST_SRC), 'utf8')) as {
    name: string;
    version: string;
  };
  const outputPath = join(outDir, `${name}-${version}.mcpb`);

  const stage = mkdtempSync(join(tmpdir(), STAGING_PREFIX));
  try {
    for (const [src, dest] of BUNDLE_FILES) {
      mkdirSync(dirname(join(stage, dest)), { recursive: true });
      copyFileSync(join(root, src), join(stage, dest));
    }
    writeFileSync(join(stage, 'package.json'), BUNDLE_PACKAGE_JSON);
    mkdirSync(outDir, { recursive: true });
    // packExtension reports failure by returning false instead of throwing.
    if (!(await packExtension({ extensionPath: stage, outputPath, silent: true }))) {
      throw new Error(`Failed to pack the .mcpb bundle into ${outputPath}`);
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return outputPath;
}

/** CLI: pack-mcpb.ts [root]; writes <root>/dist/<name>-<version>.mcpb (root defaults to the repo). */
async function main(): Promise<void> {
  const root = process.argv[2] ? resolve(process.argv[2]) : ROOT;
  try {
    console.log(await packMcpb({ outDir: join(root, 'dist'), root }));
  } catch (err) {
    // A one-line message instead of a stack trace.
    console.error(errorMessage(err));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
