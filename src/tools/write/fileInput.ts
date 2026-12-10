import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { expandHome } from '../../config.js';
import { ToolValidationError } from '../../errors.js';

/** Largest file a *_path argument may point at (it is read into memory and uploaded). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/**
 * Resolves a "file path or inline base64, plus a name" argument trio to
 * `{name, base64}`, or undefined when none of the three is given.
 */
export function resolveFileInput<P extends string, B extends string, N extends string>(
  args: Partial<Record<P | B | N, string>>,
  keys: { pathKey: P; b64Key: B; nameKey: N },
): { name: string; base64: string } | undefined {
  const { pathKey, b64Key, nameKey } = keys;
  const filePath: string | undefined = args[pathKey];
  const inline: string | undefined = args[b64Key];
  const name: string | undefined = args[nameKey];
  if (filePath !== undefined && inline !== undefined) {
    throw new ToolValidationError(`Provide either ${pathKey} or ${b64Key}, not both`);
  }
  if (filePath !== undefined) {
    const resolved = expandHome(filePath);
    let content: Buffer;
    try {
      const stat = statSync(resolved);
      // Devices and FIFOs report size 0 and may never end; only regular files are read.
      if (!stat.isFile()) throw new Error('not a regular file');
      if (stat.size > MAX_FILE_BYTES) {
        throw new Error(`file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB`);
      }
      content = readFileSync(resolved);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      throw new ToolValidationError(`Cannot read ${pathKey} ${resolved}: ${reason}`);
    }
    return { name: name ?? basename(resolved), base64: content.toString('base64') };
  }
  if (inline !== undefined) {
    if (!name) throw new ToolValidationError(`${nameKey} is required with ${b64Key}`);
    return { name, base64: inline };
  }
  if (name !== undefined) {
    throw new ToolValidationError(`${nameKey} needs ${pathKey} or ${b64Key}`);
  }
  return undefined;
}
