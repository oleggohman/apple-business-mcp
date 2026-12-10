import { ABMAPIError } from './errors.js';

/** Longest slice of a non-JSON body kept as error details. */
export const MAX_TEXT_DETAIL = 500;

export interface RawResponse {
  status: number;
  text: string;
}

/**
 * Sends one request and reads its body within `ms`; a timeout becomes
 * ABMAPIError(0, "<label> timed out ..."). Uses AbortController + setTimeout
 * (not AbortSignal.timeout) so fake timers work.
 */
export async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  ms: number,
  label: string,
): Promise<RawResponse> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ms);
  try {
    const res = await fetchFn(url, { ...init, signal: controller.signal });
    // Read the body inside the timeout window so a stalled body also aborts.
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    if (timedOut) throw new ABMAPIError(0, `${label} timed out after ${ms} ms`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Parses a response body as JSON; a non-JSON body is kept as a short text slice. */
export function parseDetails(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(0, MAX_TEXT_DETAIL);
  }
}
