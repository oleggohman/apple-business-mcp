import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packExtension } from '@anthropic-ai/mcpb';

const ROOT = join(import.meta.dirname, '..');

// Allow-list of bundle contents (source path relative to root -> path in the bundle).
const FILES: [string, string][] = [
  ['mcpb/manifest.json', 'manifest.json'],
  ['dist/index.js', 'dist/index.js'],
  ['LICENSE', 'LICENSE'],
  ['THIRD_PARTY_NOTICES', 'THIRD_PARTY_NOTICES'],
  ['README.md', 'README.md'],
];

export interface PackMcpbOptions {
  outDir: string;
  root?: string;
}

/** Packs the Claude Desktop bundle and returns the path of the written .mcpb file. */
export async function packMcpb({ outDir, root = ROOT }: PackMcpbOptions): Promise<string> {
  // Check up front: a missing manifest makes packExtension prompt interactively.
  for (const [src] of FILES) {
    if (!existsSync(join(root, src))) {
      throw new Error(`Cannot pack the .mcpb bundle: ${src} is missing (run npm run build first)`);
    }
  }
  const { version } = JSON.parse(readFileSync(join(root, 'mcpb/manifest.json'), 'utf8')) as {
    version: string;
  };
  const outputPath = join(outDir, `abm-mcp-${version}.mcpb`);

  const stage = mkdtempSync(join(tmpdir(), 'abm-mcpb-'));
  try {
    for (const [src, dest] of FILES) {
      mkdirSync(dirname(join(stage, dest)), { recursive: true });
      copyFileSync(join(root, src), join(stage, dest));
    }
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

async function main(): Promise<void> {
  try {
    console.log(await packMcpb({ outDir: join(ROOT, 'dist') }));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
