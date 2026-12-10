import { API_BASE, IS_TEST_BUILD, PRODUCTION_API_ORIGIN } from './api-base';

/**
 * Shared rules for the Wallet and BBPS (bill payment) screens.
 *
 * There is no live wallet or BBPS backend yet, so lib/wallet-service.ts and lib/bbps-service.ts are
 * PLACEHOLDER / MOCK services:
 *  - 'demo'     (test and dev builds, EXPO_PUBLIC_TEST_ENV=1): the mock services run with sample data held in
 *               memory. Every screen shows a "Demo mode" banner. Nothing is sent anywhere and no money moves.
 *  - 'not-live' (production builds): every service call fails with ServiceNotLiveError, so a production
 *               build never shows a simulated balance, transaction, bill or receipt.
 * When the real partner APIs exist, replace the mock bodies in those two files and add a 'live' mode here.
 */
export type PaymentsMode = 'demo' | 'not-live';

/** Reads an on/off build flag. Only "1" or "true" turn it on; anything else, including unset, is off. */
export function isFlagOn(value: string | undefined): boolean {
  const normalized = (value ?? '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

/**
 * Feature flag for the Wallet and BBPS Services screens: EXPO_PUBLIC_WALLET_BBPS_ENABLED, default OFF.
 *  - Off: Home keeps the original "Cash on Credit Card" and "Recharge & Pay Bills" cards and behaviour, and a
 *         direct link to /wallet or /bbps goes back to Home. Production builds keep it off until launch.
 *  - On:  Home shows the Wallet card and opens /wallet and /bbps (still 'not-live' outside demo builds, below).
 * Like every EXPO_PUBLIC_* value it is fixed when the app is built, so build with --clear or from a clean checkout.
 */
export const WALLET_BBPS_ENABLED: boolean = isFlagOn(process.env.EXPO_PUBLIC_WALLET_BBPS_ENABLED);

export interface PaymentsEnvironment {
  isTestBuild: boolean;
  apiBase: string;
  /** The website's host name on web; null in the native app. */
  webHost: string | null;
}

/**
 * Demo mode needs ALL of: a test build, a non-production API, and (on web) a non-production website.
 * The runtime checks matter: Expo inlines EXPO_PUBLIC_* values at build time and a stale build cache can
 * carry a test value into a production export. Even then, the production site and API never show demo data.
 */
export function resolvePaymentsMode(environment: PaymentsEnvironment): PaymentsMode {
  const productionHost = new URL(PRODUCTION_API_ORIGIN).hostname;
  const host = (environment.webHost ?? '').toLowerCase();
  const onProductionWebsite = host === productionHost || host === `www.${productionHost}`;
  const usesProductionApi = environment.apiBase.replace(/\/+$/, '').toLowerCase() === PRODUCTION_API_ORIGIN;
  return environment.isTestBuild && !onProductionWebsite && !usesProductionApi ? 'demo' : 'not-live';
}

const currentWebHost =
  typeof window !== 'undefined' && typeof window.location?.hostname === 'string' ? window.location.hostname : null;

export const PAYMENTS_MODE: PaymentsMode = resolvePaymentsMode({ isTestBuild: IS_TEST_BUILD, apiBase: API_BASE, webHost: currentWebHost });
export const IS_PAYMENTS_DEMO = PAYMENTS_MODE === 'demo';

export class ServiceNotLiveError extends Error {
  constructor(service = 'This service') {
    super(`${service} is not live yet. No money was moved.`);
    this.name = 'ServiceNotLiveError';
  }
}

/** A request the service refused (invalid input, not enough balance, bill not found). Nothing was charged. */
export class PaymentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentError';
  }
}

/** Every mock service call starts here: outside demo builds it refuses, so nothing is ever simulated. */
export function assertDemoMode(mode: PaymentsMode, service: string): void {
  if (mode !== 'demo') throw new ServiceNotLiveError(service);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Something went wrong. No money was moved.';
}

/** Simulated network time for the mock services, so loading states are visible in demo builds. */
export const demoDelay = (ms = 650) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ─── Money ──────────────────────────────────────────────────────────────────

/** Indian grouping: 1234567.5 -> "₹12,34,567.50" (or "₹12,34,568" with 0 decimals). */
export function formatRupees(amount: number, decimals: 0 | 2 = 2): string {
  const negative = amount < 0;
  const [whole, fraction] = Math.abs(amount).toFixed(decimals).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}₹${rest ? `${rest},${last3}` : last3}${fraction ? `.${fraction}` : ''}`;
}

/** Rounds to paise, avoiding floating point drift in sums. */
export const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** Parses a typed rupee amount (digits, optional commas, up to 2 decimals). Returns null when invalid. */
export function parseAmount(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  return roundMoney(Number(cleaned));
}

export interface AmountRule {
  min: number;
  max: number;
  /** When given, the amount may not exceed it (the available wallet balance). */
  balance?: number;
}

/** Returns an error message for the typed amount, or null when it is valid. */
export function validateAmount(text: string, rule: AmountRule): string | null {
  if (!text.trim()) return 'Enter an amount';
  const amount = parseAmount(text);
  if (amount === null) return 'Enter a valid amount, like 500 or 499.50';
  if (amount < rule.min) return `The minimum amount is ${formatRupees(rule.min, 0)}`;
  if (amount > rule.max) return `The maximum amount is ${formatRupees(rule.max, 0)}`;
  if (rule.balance !== undefined && amount > rule.balance) {
    return `Not enough wallet balance (available ${formatRupees(rule.balance)})`;
  }
  return null;
}

// ─── Field validation ──────────────────────────────────────────────────────

export const isValidUpiId = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(value.trim());
export const isValidIfsc = (value: string) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value.trim().toUpperCase());
export const isValidAccountNumber = (value: string) => /^\d{9,18}$/.test(value.trim());
export const isValidMobile = (value: string) => /^[6-9]\d{9}$/.test(value.trim());
export const isValidPersonName = (value: string) => /^[A-Za-z][A-Za-z .'-]{1,59}$/.test(value.trim());

/** Shows only the last four characters: "123456789" -> "•••• 6789". */
export function maskTail(value: string, visible = 4): string {
  const tail = value.trim().slice(-visible);
  return `•••• ${tail}`;
}

// ─── Dates ──────────────────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (value: number) => String(value).padStart(2, '0');

export function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${pad(date.getDate())} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const hours = date.getHours();
  return `${hours % 12 === 0 ? 12 : hours % 12}:${pad(date.getMinutes())} ${hours < 12 ? 'am' : 'pm'}`;
}

export const formatDateTime = (value: string | Date) => `${formatDate(value)}, ${formatTime(value)}`;

/** Parses "DD-MM-YYYY" or "DD/MM/YYYY" into a local date, rejecting impossible dates such as 31-02-2026. */
export function parseDayInput(text: string): Date | null {
  const match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text.trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export const formatDayInput = (date: Date) => `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;

export const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const endOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
