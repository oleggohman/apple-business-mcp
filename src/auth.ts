import { createPrivateKey, randomUUID, type KeyObject } from 'node:crypto';
import { SignJWT } from 'jose';
import type { Credentials } from './config.js';
import { ABMAPIError, ABMConfigError, errorMessage } from './errors.js';
import { fetchWithTimeout, parseDetails } from './http.js';

// Apple quirk: the token POST goes to the v1 path, but the assertion audience
// must be the v2 URL.
export const TOKEN_URL = 'https://account.apple.com/auth/oauth2/token';
export const ASSERTION_AUDIENCE = 'https://account.apple.com/auth/oauth2/v2/token';

const ASSERTION_LIFETIME_S = 3600;
const ASSERTION_REFRESH_EARLY_MS = 5 * 60_000;
const TOKEN_REFRESH_EARLY_MS = 60_000;
const DEFAULT_TOKEN_TTL_S = 3600;
const TOKEN_TIMEOUT_MS = 30_000;

/** Parses the EC private key; throws ABMConfigError when the PEM is unusable. */
export function parsePrivateKey(pem: string): KeyObject {
  try {
    return createPrivateKey(pem);
  } catch (e) {
    throw new ABMConfigError(`Invalid private key PEM: ${errorMessage(e)}`);
  }
}

export interface TokenProviderOptions {
  credentials: Credentials;
  scope: string;
  fetch?: typeof fetch;
  /** Current time in milliseconds (injectable for tests). */
  now?: () => number;
}

/** Builds the ES256 client assertion and caches the OAuth access token. */
export class ABMTokenProvider {
  private readonly credentials: Credentials;
  private readonly scope: string;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private key?: KeyObject;
  private assertion?: { jwt: string; expiresAtMs: number };
  private token?: { value: string; expiresAtMs: number };
  private inflight?: Promise<string>;

  constructor(opts: TokenProviderOptions) {
    this.credentials = opts.credentials;
    this.scope = opts.scope;
    this.fetchFn = opts.fetch ?? fetch;
    this.now = opts.now ?? Date.now;
  }

  /** Returns a signed client assertion, reusing it until 5 min before expiry. */
  async getAssertion(): Promise<string> {
    const nowMs = this.now();
    if (this.assertion && nowMs < this.assertion.expiresAtMs - ASSERTION_REFRESH_EARLY_MS) {
      return this.assertion.jwt;
    }
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + ASSERTION_LIFETIME_S;
    const { clientId, keyId } = this.credentials;
    const jwt = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: keyId, typ: 'JWT' })
      .setIssuer(clientId)
      .setSubject(clientId)
      .setAudience(ASSERTION_AUDIENCE)
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .setJti(randomUUID())
      .sign(this.privateKey());
    this.assertion = { jwt, expiresAtMs: exp * 1000 };
    return jwt;
  }

  /** Returns a valid access token; concurrent callers share one request. */
  async getToken(): Promise<string> {
    if (this.token && this.now() < this.token.expiresAtMs - TOKEN_REFRESH_EARLY_MS) {
      return this.token.value;
    }
    this.inflight ??= this.fetchToken().finally(() => {
      this.inflight = undefined;
    });
    return this.inflight;
  }

  /** Drops the cached access token (e.g. after a 401). */
  invalidate(): void {
    this.token = undefined;
  }

  private privateKey(): KeyObject {
    this.key ??= parsePrivateKey(this.credentials.privateKeyPem);
    return this.key;
  }

  private async fetchToken(): Promise<string> {
    const assertion = await this.getAssertion();
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.credentials.clientId,
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
      scope: this.scope,
    });
    // Without a timeout a stalled token endpoint would hang every caller sharing inflight.
    const { status, text } = await fetchWithTimeout(
      this.fetchFn,
      TOKEN_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      TOKEN_TIMEOUT_MS,
      'Token request',
    );
    const parsed = parseDetails(text);
    if (status !== 200) {
      throw new ABMAPIError(status, `Token request failed (HTTP ${status})`, parsed);
    }
    const data = parsed as { access_token?: unknown; expires_in?: unknown };
    if (typeof data.access_token !== 'string' || !data.access_token) {
      throw new ABMAPIError(status, 'Token response has no access_token', parsed);
    }
    const ttl = typeof data.expires_in === 'number' ? data.expires_in : DEFAULT_TOKEN_TTL_S;
    this.token = { value: data.access_token, expiresAtMs: this.now() + ttl * 1000 };
    return data.access_token;
  }
}
