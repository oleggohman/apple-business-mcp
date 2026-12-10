const MASKED_KEYS = new Set(['secret', 'newpassword', 'currentpassword', 'password']);
// scheme://userinfo@ at the start of a URL (webhook urls may embed credentials).
const USERINFO_RE = /^([a-z][a-z0-9+.-]*:\/\/)[^/?#]*@/i;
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
  // Keys whose string value is a base64 blob (profile / certificate payloads).
  const isBlobKey =
    key === 'configurationprofile' || (key === 'data' && parent === 'servercertificate');
  if (isBlobKey || (value.length >= LONG_BLOB && BASE64_RE.test(value))) return blob(value);
  return value.replace(USERINFO_RE, '$1<redacted>@');
}

/** Deep copy with secrets, passwords, URL credentials and base64 payloads masked (for dry_run output). */
export function redact(value: unknown): unknown {
  return walk(value, '', '');
}
