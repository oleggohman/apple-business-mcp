import { ABMAPIError } from './errors.js';
import { MAX_TEXT_DETAIL, fetchWithTimeout, parseDetails, type RawResponse } from './http.js';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
export type QueryValue = string | number | boolean | undefined;

/** The slice of the token provider the client needs. */
export interface TokenSource {
  getToken(): Promise<string>;
  invalidate(): void;
}

export interface ClientOptions {
  /** API host without trailing slash, e.g. https://api-business.apple.com */
  host: string;
  tokens: TokenSource;
  fetch?: typeof fetch;
}

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
}

const REQUEST_TIMEOUT_MS = 30_000;

/** Apple Business/School Manager HTTP client (JSON:API). */
export class ABMClient {
  private readonly host: string;
  private readonly tokens: TokenSource;
  private readonly fetchFn: typeof fetch;

  constructor(opts: ClientOptions) {
    this.host = opts.host.replace(/\/+$/, '');
    this.tokens = opts.tokens;
    this.fetchFn = opts.fetch ?? fetch;
  }

  /** Sends one request; 204 yields {}. Retries once on 401 with a fresh token. */
  async request(method: HttpMethod, path: string, opts: RequestOptions = {}): Promise<unknown> {
    const url = this.buildUrl(path, opts.query);
    let res = await this.send(method, url, path, opts.body);
    if (res.status === 401) {
      this.tokens.invalidate();
      res = await this.send(method, url, path, opts.body);
    }
    return this.parse(res, method, path);
  }

  /** Collects `data` items across `links.next` pages; limit 0 = all. */
  async getPaginated(
    path: string,
    query: Record<string, QueryValue>,
    limit: number,
  ): Promise<unknown[]> {
    const items: unknown[] = [];
    let nextPath: string | undefined = path;
    let nextQuery: Record<string, QueryValue> | undefined = query;
    const seen = new Set<string>();
    while (nextPath) {
      // A repeated page URL would loop forever (limit 0) or return duplicates.
      const url = this.buildUrl(nextPath, nextQuery);
      if (seen.has(url)) {
        throw new ABMAPIError(200, `GET ${path} pagination failed: links.next repeats a page`, {
          next: nextPath,
        });
      }
      seen.add(url);
      const page = (await this.request('GET', nextPath, { query: nextQuery })) as {
        data?: unknown;
        links?: { next?: unknown };
      };
      if (Array.isArray(page.data)) items.push(...page.data);
      if (limit > 0 && items.length >= limit) return items.slice(0, limit);
      const next = page.links?.next;
      nextPath = typeof next === 'string' && next ? this.relativize(next) : undefined;
      nextQuery = undefined; // the cursor is embedded in the next link
    }
    return items;
  }

  // Always rebuilt on the configured host so the token never leaves it. A path
  // prefix of the host (ABM_API_HOST=https://proxy/abm) is cut so it is not doubled.
  private relativize(link: string): string {
    const u = new URL(link, this.host);
    const prefix = new URL(this.host).pathname.replace(/\/+$/, '');
    const pathname =
      prefix && u.pathname.startsWith(prefix + '/') ? u.pathname.slice(prefix.length) : u.pathname;
    return pathname + u.search;
  }

  private buildUrl(path: string, query?: Record<string, QueryValue>): string {
    const url = new URL(this.host + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.append(key, String(value));
    }
    return url.toString();
  }

  private async send(
    method: HttpMethod,
    url: string,
    path: string,
    body: unknown,
  ): Promise<RawResponse> {
    const token = await this.tokens.getToken();
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetchWithTimeout(this.fetchFn, url, init, REQUEST_TIMEOUT_MS, `${method} ${path}`);
  }

  private parse(res: RawResponse, method: string, path: string): unknown {
    const { text } = res;
    if (res.status >= 400) {
      const message =
        res.status === 404 ? `Not found: ${path}` : `${method} ${path} failed (HTTP ${res.status})`;
      throw new ABMAPIError(res.status, message, parseDetails(text));
    }
    if (res.status === 204 || !text.trim()) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new ABMAPIError(
        res.status,
        `${method} ${path} returned invalid JSON`,
        text.slice(0, MAX_TEXT_DETAIL),
      );
    }
  }
}
