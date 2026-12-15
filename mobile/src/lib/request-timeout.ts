/** Application submissions give up after 30 seconds, like the Personal Loan client, so the form can be retried. */
export const REQUEST_TIMEOUT_MS = 30000;
export const REQUEST_TIMEOUT_MESSAGE = 'The connection timed out. Retry with the same details; your application will not be duplicated.';

export class RequestTimeoutError extends Error {
  constructor() {
    super(REQUEST_TIMEOUT_MESSAGE);
    this.name = 'RequestTimeoutError';
  }
}

/**
 * fetch + JSON body under one hard timeout. On timeout the request is aborted and a RequestTimeoutError is thrown;
 * every other failure passes through unchanged. A body that is not JSON resolves as null.
 * Callers keep their idempotency key, so a retry after a timeout cannot create a duplicate application.
 */
export async function fetchJsonWithTimeout(input: string, init: RequestInit = {}, ms: number = REQUEST_TIMEOUT_MS): Promise<{ response: Response; body: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    const body = await response.json().catch(() => null);
    if (controller.signal.aborted) throw new RequestTimeoutError();
    return { response, body };
  } catch (error) {
    if (controller.signal.aborted) throw new RequestTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
