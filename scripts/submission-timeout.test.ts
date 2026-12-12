import { afterAll, afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { createHash } from 'node:crypto';
const storage = new Map<string, string>();
mock.module('@react-native-async-storage/async-storage', () => ({ default: { getItem: async (k: string) => storage.get(k) ?? null, setItem: async (k: string, v: string) => { storage.set(k, v); }, removeItem: async (k: string) => { storage.delete(k); } } }));
mock.module('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID(), CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_algorithm: string, value: string) => createHash('sha256').update(value).digest('hex') }));
const { fetchJsonWithTimeout, REQUEST_TIMEOUT_MESSAGE, REQUEST_TIMEOUT_MS } = await import('../mobile/src/lib/request-timeout');
const { submitVehicleLoanLead } = await import('../mobile/src/lib/vehicle-loan-api');
const { submitBusinessLoanLead } = await import('../mobile/src/lib/business-loan-api');
const { submitLifeInsuranceLead } = await import('../mobile/src/lib/life-insurance-api');
const { submitServiceApplication } = await import('../mobile/src/lib/service-application-api');

const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
afterAll(() => { globalThis.fetch = originalFetch; globalThis.setTimeout = originalSetTimeout; });
beforeEach(() => storage.clear());
afterEach(() => { globalThis.setTimeout = originalSetTimeout; });
/** A server that never answers: the request only ends when the client aborts it. */
const hanging = (keys: string[] = []) => mock((_url: any, options: any) => {
  keys.push(options?.headers?.['Idempotency-Key']);
  expect(options.signal).toBeInstanceOf(AbortSignal);
  return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
});
/** Runs the client's 30-second timer in a few milliseconds. */
function fastTimers() {
  const seen: number[] = [];
  globalThis.setTimeout = ((fn: (...args: any[]) => void, ms?: number, ...args: any[]) => { seen.push(ms ?? 0); return originalSetTimeout(fn, Math.min(ms ?? 0, 5), ...args); }) as typeof setTimeout;
  return seen;
}

test('the helper aborts a hung request after the timeout and reports a retryable message', async () => {
  expect(REQUEST_TIMEOUT_MS).toBe(30000);
  globalThis.fetch = hanging() as any;
  await expect(fetchJsonWithTimeout('http://127.0.0.1:9/x', {}, 10)).rejects.toThrow(REQUEST_TIMEOUT_MESSAGE);
  expect(REQUEST_TIMEOUT_MESSAGE).toBe('The connection timed out. Retry with the same details; your application will not be duplicated.');
});

test('other failures pass through unchanged and a non-JSON body resolves as null', async () => {
  globalThis.fetch = mock(async () => { throw new Error('Network request failed'); }) as any;
  await expect(fetchJsonWithTimeout('http://127.0.0.1:9/x')).rejects.toThrow('Network request failed');
  globalThis.fetch = mock(async () => new Response('bad gateway', { status: 502 })) as any;
  const { response, body } = await fetchJsonWithTimeout('http://127.0.0.1:9/x');
  expect([response.status, body]).toEqual([502, null]);
});

const vehicle = { phoneNumber: '9876543210', full_name: 'Timeout Customer', vehicle_condition: 'New Vehicle', vehicle_type: 'Car' } as any;
test('a timed-out submission releases the lock so the same details can be retried with the same key', async () => {
  const seen = fastTimers();
  const keys: string[] = [];
  globalThis.fetch = hanging(keys) as any;
  await expect(submitVehicleLoanLead(vehicle)).rejects.toThrow(REQUEST_TIMEOUT_MESSAGE);
  expect(seen).toContain(30000);
  // Before the fix a hung request kept the module lock forever ("A submission is already in progress.").
  const data = { id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  globalThis.fetch = mock(async (_url: any, options: any) => { keys.push(options.headers['Idempotency-Key']); return Response.json({ success: true, data }); }) as any;
  expect(await submitVehicleLoanLead(vehicle)).toMatchObject(data);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

test('a network failure also releases the lock, and changed details stay blocked until confirmed', async () => {
  globalThis.fetch = mock(async () => { throw new Error('Network request failed'); }) as any;
  await expect(submitVehicleLoanLead(vehicle)).rejects.toThrow('Network request failed');
  await expect(submitVehicleLoanLead({ ...vehicle, full_name: 'Changed' })).rejects.toThrow('awaiting confirmation');
  await expect(submitVehicleLoanLead(vehicle)).rejects.toThrow('Network request failed'); // not "already in progress"
});

test('business, life and service clients all send an abort signal and time out', async () => {
  fastTimers();
  const sends: [string, () => Promise<unknown>][] = [
    ['business', () => submitBusinessLoanLead({ phoneNumber: '9876543210', full_name: 'Timeout Customer', business_type: 'Retail', loan_purpose: 'Expansion' } as any)],
    ['life', () => submitLifeInsuranceLead({ phoneNumber: '9876543210', fullName: 'Timeout Customer', selectedLifeInsurer: 'Test', policyType: 'Term Insurance', premiumSlab: '₹10,000', premiumOtherAmount: '' } as any)],
    ['service', () => submitServiceApplication('health-insurance', { fullName: 'Timeout Customer' }, 'stable-key')],
  ];
  for (const [, send] of sends) {
    globalThis.fetch = hanging() as any;
    await expect(send()).rejects.toThrow(REQUEST_TIMEOUT_MESSAGE);
  }
});
