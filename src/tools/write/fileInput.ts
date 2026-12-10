import { readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { expandHome } from '../../config.js';
import { ToolValidationError, errorMessage } from '../../errors.js';

/** Largest file a *_path argument may point at (it is read into memory and uploaded). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

// PEM header of any private key (PKCS#8, EC, RSA, OpenSSH, encrypted).
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

/** True when the real path lies under ~/.ssh (symlinks resolved on both sides). */
function isUnderSshDir(realPath: string): boolean {
  let sshDir = join(homedir(), '.ssh');
  try {
    sshDir = realpathSync(sshDir);
  } catch {
    // No ~/.ssh on this host; compare with the plain path.
  }
  const rel = relative(sshDir, realPath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Reads a *_path argument. Refuses what must never be uploaded: anything under
 * ~/.ssh and any file holding a PEM private key (such as the ABM API key).
 */
function readUpload(path: string): Buffer {
  const real = realpathSync(path);
  if (isUnderSshDir(real)) throw new Error('files under ~/.ssh are not accepted');
  const stat = statSync(real);
  // Devices and FIFOs report size 0 and may never end; only regular files are read.
  if (!stat.isFile()) throw new Error('not a regular file');
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB`);
  }
  const content = readFileSync(real);
  if (PRIVATE_KEY_RE.test(content.toString('latin1'))) {
    throw new Error('the file contains a private key');
  }
  return content;
}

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
      content = readUpload(resolved);
    } catch (e) {
      throw new ToolValidationError(`Cannot read ${pathKey} ${resolved}: ${errorMessage(e)}`);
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
