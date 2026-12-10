const MASKED_KEYS = new Set(['secret', 'newpassword', 'currentpassword', 'password']);
// Keys whose string value is a base64 blob (certificate / profile payloads).
const BLOB_KEYS = new Set(['configurationprofile', 'certificate', 'profile']);
const BASE64_RE = /^[A-Za-z0-9+/\r\n]+={0,2}$/;
const LONG_BLOB = 256;

function blob(value: string): string {
  return `<redacted ${Buffer.from(value, 'base64').length} bytes>`;
}

function walk(value: unknown, key: string, parent: string): unknown {
  if (Array.isArray(value)) return value.map((v) => walk(v, key, parent));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, walk(v, k.toLowerCase(), key)]),
    );
  }
  if (typeof value !== 'string') return value;
  if (MASKED_KEYS.has(key)) return '<redacted>';
  const isBlobKey = BLOB_KEYS.has(key) || (key === 'data' && parent === 'servercertificate');
  if (isBlobKey || (value.length >= LONG_BLOB && BASE64_RE.test(value))) return blob(value);
  return value;
}

/** Deep copy with secrets, passwords and base64 payloads masked (for dry_run output). */
export function redact(value: unknown): unknown {
  return walk(value, '', '');
}
