import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from './api-base';
import { fetchJsonWithTimeout } from './request-timeout';
export type ServiceProduct = 'credit-cards' | 'bank-accounts' | 'insta-loans' | 'health-insurance' | 'motor-insurance';
export type SavedServiceReceipt = { id: string; referenceNumber: string; createdAt: string };
const BACKEND_URL = API_BASE;
export class ServiceSubmissionError extends Error { constructor(message: string, public status: number) { super(message); } }
async function receipt(request: Promise<{ response: Response; body: any }>): Promise<SavedServiceReceipt> {
  const { response, body } = await request;
  if (!response.ok || body?.success !== true || typeof body.data?.id !== 'string' || !body.data.id.trim()
    || typeof body.data?.referenceNumber !== 'string' || !body.data.referenceNumber.trim()
    || typeof body.data?.createdAt !== 'string' || !Number.isFinite(Date.parse(body.data.createdAt)))
    throw new ServiceSubmissionError(body?.message || 'Unable to confirm a saved application. Please retry.', response.status);
  return body.data;
}
export async function submitServiceApplication(product: ServiceProduct, input: Record<string, unknown>, key: string) {
  return receipt(fetchJsonWithTimeout(`${BACKEND_URL.replace(/\/$/, '')}/api/services/${product}/applications`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(input),
  }));
}
export async function verifyServiceReceipt(product: ServiceProduct, id: string) {
  const key = await AsyncStorage.getItem(`service-receipt:${product}:${id}`);
  if (!key) throw new Error('Application receipt is not available on this device.');
  return receipt(fetchJsonWithTimeout(`${BACKEND_URL.replace(/\/$/, '')}/api/services/${product}/receipts/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${key}` } }));
}
