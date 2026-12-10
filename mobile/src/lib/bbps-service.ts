/**
 * BBPS (bill payment) service: PLACEHOLDER / MOCK IMPLEMENTATION.
 *
 * No BBPS partner (a Bharat BillPay operating unit or aggregator) is connected yet. See lib/payments-core.ts:
 *  - demo builds: biller lists, bills, plans and receipts below are SAMPLE DATA. No bill is fetched from a
 *    biller and no bill is paid. Sample plans and amounts are not real operator prices.
 *  - production builds: every function rejects with ServiceNotLiveError.
 *
 * To go live, load billers and input fields from the partner's biller directory, replace fetchBill/payBill
 * with partner API calls through lib/api-base, and keep these signatures so the screens need no change.
 */
import {
  PAYMENTS_MODE,
  PaymentError,
  assertDemoMode,
  demoDelay,
  formatDate,
  formatRupees,
  maskTail,
  roundMoney,
} from './payments-core';
import { payFromWallet } from './wallet-service';

export type BbpsCategoryId =
  | 'electricity'
  | 'credit-card'
  | 'loan-repayment'
  | 'water'
  | 'gas'
  | 'fastag'
  | 'broadband'
  | 'dth'
  | 'mobile-prepaid'
  | 'mobile-postpaid'
  | 'cable-tv';

export interface BbpsField {
  key: string;
  label: string;
  placeholder: string;
  hint: string;
  pattern: RegExp;
  error: string;
  keyboard: 'default' | 'number-pad' | 'phone-pad';
  maxLength: number;
  /** Uppercased with spaces and hyphens removed before validation (vehicle numbers, alphanumeric IDs). */
  normalize?: boolean;
}

/** fixed: pay the fetched amount · credit-card: total, minimum or other · plans: pick a plan · custom: enter an amount. */
export type AmountMode = 'fixed' | 'credit-card' | 'plans' | 'custom';

export interface BbpsCategory {
  id: BbpsCategoryId;
  label: string;
  group: 'utilities' | 'telecom';
  billerLabel: string;
  billers: string[];
  fields: BbpsField[];
  fetchLabel: string;
  amountMode: AmountMode;
  amountRange: { min: number; max: number };
}

export const BBPS_GROUPS = [
  { id: 'utilities', title: 'Utilities', columns: 4 },
  { id: 'telecom', title: 'Telecom & Recharges', columns: 3 },
] as const;

const alphanumeric = (label: string, placeholder: string, hint: string, min = 6): BbpsField => ({
  key: 'account',
  label,
  placeholder,
  hint,
  pattern: new RegExp(`^[A-Z0-9]{${min},20}$`),
  error: `Enter ${min} to 20 letters or digits`,
  keyboard: 'default',
  maxLength: 24,
  normalize: true,
});

const mobileField: BbpsField = {
  key: 'account',
  label: 'Mobile number',
  placeholder: '10-digit mobile number',
  hint: 'The number you want to pay for',
  pattern: /^[6-9]\d{9}$/,
  error: 'Enter a valid 10-digit mobile number',
  keyboard: 'phone-pad',
  maxLength: 10,
};

/** Order and grouping follow the BBPS Services design: 8 utilities, then 3 telecom services. */
export const BBPS_CATEGORIES: BbpsCategory[] = [
  {
    id: 'electricity',
    label: 'Electricity',
    group: 'utilities',
    billerLabel: 'Electricity board',
    billers: ['TGSPDCL (Telangana South)', 'TGNPDCL (Telangana North)', 'APEPDCL (Andhra Pradesh East)', 'BESCOM (Bengaluru)', 'MSEDCL (Maharashtra)', 'Tata Power (Mumbai)', 'Adani Electricity (Mumbai)'],
    fields: [alphanumeric('Consumer number', 'e.g. 1102345678', 'Printed at the top of your electricity bill')],
    fetchLabel: 'Fetch bill',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 200000 },
  },
  {
    id: 'credit-card',
    label: 'Credit Card Bill',
    group: 'utilities',
    billerLabel: 'Card issuer',
    billers: ['HDFC Bank', 'ICICI Bank', 'SBI Card', 'Axis Bank', 'Kotak Mahindra Bank', 'IDFC FIRST Bank'],
    fields: [
      { key: 'account', label: 'Last 4 digits of the card', placeholder: 'e.g. 4321', hint: 'Never share your full card number or CVV', pattern: /^\d{4}$/, error: 'Enter the last 4 digits', keyboard: 'number-pad', maxLength: 4 },
      { ...mobileField, key: 'mobile', label: 'Mobile number registered with the card', hint: 'Used by the bank to find your bill' },
    ],
    fetchLabel: 'Fetch bill',
    amountMode: 'credit-card',
    amountRange: { min: 100, max: 500000 },
  },
  {
    id: 'loan-repayment',
    label: 'Loan Repayment',
    group: 'utilities',
    billerLabel: 'Lender',
    billers: ['Bajaj Finance', 'HDFC Bank', 'ICICI Bank', 'Tata Capital', 'Muthoot Finance', 'L&T Finance'],
    fields: [alphanumeric('Loan account number', 'e.g. LAN4001234567', 'Shown in your loan agreement or EMI messages')],
    fetchLabel: 'Fetch EMI',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 500000 },
  },
  {
    id: 'water',
    label: 'Water',
    group: 'utilities',
    billerLabel: 'Water board',
    billers: ['HMWSSB (Hyderabad)', 'Delhi Jal Board', 'BWSSB (Bengaluru)', 'MCGM Water (Mumbai)', 'GVMC Water (Visakhapatnam)'],
    fields: [alphanumeric('Consumer number / CAN', 'e.g. 012345678', 'Printed on your water bill', 5)],
    fetchLabel: 'Fetch bill',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 100000 },
  },
  {
    id: 'gas',
    label: 'Gas Bill',
    group: 'utilities',
    billerLabel: 'Gas provider',
    billers: ['Bhagyanagar Gas', 'Indraprastha Gas', 'Mahanagar Gas', 'Gujarat Gas', 'Adani Total Gas'],
    fields: [alphanumeric('Customer ID / BP number', 'e.g. 500123456', 'Printed on your piped gas bill')],
    fetchLabel: 'Fetch bill',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 100000 },
  },
  {
    id: 'fastag',
    label: 'FASTag Recharge',
    group: 'utilities',
    billerLabel: 'FASTag issuer bank',
    billers: ['ICICI Bank FASTag', 'HDFC Bank FASTag', 'SBI FASTag', 'Axis Bank FASTag', 'IDFC FIRST Bank FASTag', 'Kotak Mahindra Bank FASTag'],
    fields: [
      { key: 'account', label: 'Vehicle number', placeholder: 'e.g. TS09AB1234', hint: 'As printed on the registration certificate', pattern: /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/, error: 'Enter a valid vehicle number, like TS09AB1234', keyboard: 'default', maxLength: 13, normalize: true },
    ],
    fetchLabel: 'Fetch details',
    amountMode: 'custom',
    amountRange: { min: 100, max: 10000 },
  },
  {
    id: 'broadband',
    label: 'Broadband / Landline',
    group: 'utilities',
    billerLabel: 'Provider',
    billers: ['Airtel Broadband', 'JioFiber', 'ACT Fibernet', 'BSNL Landline & Broadband', 'Hathway Broadband'],
    fields: [alphanumeric('Account number or landline with STD code', 'e.g. 04012345678', 'Printed on your broadband or landline bill')],
    fetchLabel: 'Fetch bill',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 50000 },
  },
  {
    id: 'dth',
    label: 'DTH Recharge',
    group: 'utilities',
    billerLabel: 'DTH operator',
    billers: ['Tata Play', 'Airtel Digital TV', 'Dish TV', 'Sun Direct', 'd2h'],
    fields: [
      { key: 'account', label: 'Subscriber ID', placeholder: 'e.g. 1023456789', hint: 'Press the Home button on your remote to see it', pattern: /^\d{8,12}$/, error: 'Enter 8 to 12 digits', keyboard: 'number-pad', maxLength: 12 },
    ],
    fetchLabel: 'Fetch details',
    amountMode: 'custom',
    amountRange: { min: 50, max: 10000 },
  },
  {
    id: 'mobile-prepaid',
    label: 'Mobile Recharge',
    group: 'telecom',
    billerLabel: 'Operator',
    billers: ['Airtel', 'Jio', 'Vi', 'BSNL'],
    fields: [mobileField],
    fetchLabel: 'View plans',
    amountMode: 'plans',
    amountRange: { min: 10, max: 5000 },
  },
  {
    id: 'mobile-postpaid',
    label: 'Mobile Postpaid',
    group: 'telecom',
    billerLabel: 'Operator',
    billers: ['Airtel Postpaid', 'Jio Postpaid', 'Vi Postpaid', 'BSNL Postpaid'],
    fields: [mobileField],
    fetchLabel: 'Fetch bill',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 50000 },
  },
  {
    id: 'cable-tv',
    label: 'Cable TV',
    group: 'telecom',
    billerLabel: 'Cable operator',
    billers: ['Hathway Digital', 'GTPL Hathway', 'Asianet Digital', 'DEN Networks'],
    fields: [alphanumeric('Account / VC number', 'e.g. 3001234567', 'Printed on your cable bill or set-top box')],
    fetchLabel: 'Fetch bill',
    amountMode: 'fixed',
    amountRange: { min: 1, max: 20000 },
  },
];

export const getBbpsCategory = (id: string | undefined) => BBPS_CATEGORIES.find((category) => category.id === id);

export const normalizeFieldValue = (field: BbpsField, value: string) =>
  field.normalize ? value.replace(/[\s-]/g, '').toUpperCase() : value.trim();

export function validateBbpsField(field: BbpsField, value: string): string | null {
  const normalized = normalizeFieldValue(field, value);
  if (!normalized) return `Enter the ${field.label.toLowerCase()}`;
  return field.pattern.test(normalized) ? null : field.error;
}

export interface RechargePlan {
  id: string;
  amount: number;
  validity: string;
  benefits: string;
}

export interface FetchedBill {
  customerName: string;
  /** Safe-to-show version of the number entered (masked where it identifies an account). */
  accountLabel: string;
  lines: { label: string; value: string }[];
  /** null for recharges, where the customer chooses the amount. */
  amountDue: number | null;
  minimumDue?: number;
  plans?: RechargePlan[];
  suggestedAmounts?: number[];
}

export type BillPaymentMethod = 'wallet' | 'upi';
export const BILL_METHOD_LABELS: Record<BillPaymentMethod, string> = { wallet: 'Wallet balance', upi: 'UPI' };

export interface BillReceipt {
  status: 'success' | 'failed';
  bbpsReference: string;
  transactionId: string;
  paidAt: string;
  amount: number;
  categoryLabel: string;
  biller: string;
  customerName: string;
  accountLabel: string;
  method: BillPaymentMethod;
  failureReason?: string;
}

/** DEMO plans: illustrative only, not real operator prices or benefits. */
const DEMO_PLANS: RechargePlan[] = [
  { id: 'demo-199', amount: 199, validity: '28 days', benefits: '1.5 GB/day · Unlimited calls · 100 SMS/day' },
  { id: 'demo-299', amount: 299, validity: '28 days', benefits: '2 GB/day · Unlimited calls · 100 SMS/day' },
  { id: 'demo-479', amount: 479, validity: '56 days', benefits: '1.5 GB/day · Unlimited calls · 100 SMS/day' },
  { id: 'demo-719', amount: 719, validity: '84 days', benefits: '1.5 GB/day · Unlimited calls · 100 SMS/day' },
];

const SERVICE = 'Bill payment';
const DAY = 86_400_000;
let sequence = 0;
const nextRef = (prefix: string) => `${prefix}${Date.now().toString(36).toUpperCase()}${(++sequence).toString(36).toUpperCase()}`;

/** Stable pseudo-random number per account, so the same number always shows the same sample bill. */
function seedOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
const between = (seed: number, min: number, max: number, wholeRupees = false) => {
  const value = min + ((seed % 100000) / 100000) * (max - min);
  return wholeRupees ? Math.round(value) : roundMoney(value);
};

function checkInput(categoryId: BbpsCategoryId, biller: string, values: Record<string, string>): BbpsCategory {
  const category = getBbpsCategory(categoryId);
  if (!category) throw new PaymentError('This bill type is not available.');
  if (!category.billers.includes(biller)) throw new PaymentError(`Choose the ${category.billerLabel.toLowerCase()}.`);
  for (const field of category.fields) {
    const error = validateBbpsField(field, values[field.key] ?? '');
    if (error) throw new PaymentError(error);
  }
  return category;
}

export async function fetchBill(input: { categoryId: BbpsCategoryId; biller: string; values: Record<string, string> }): Promise<FetchedBill> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  const category = checkInput(input.categoryId, input.biller, input.values);
  await demoDelay(1000);
  const primaryField = category.fields[0];
  const account = normalizeFieldValue(primaryField, input.values[primaryField.key] ?? '');
  if (account.endsWith('0000')) {
    throw new PaymentError(`No bill was found for this number at ${input.biller} (demo). Check the number and try again.`);
  }
  const seed = seedOf(`${category.id}|${input.biller}|${account}`);
  const now = Date.now();
  const billDate = formatDate(new Date(now - (12 + (seed % 9)) * DAY));
  const dueDate = formatDate(new Date(now + (4 + (seed % 10)) * DAY));
  const billNumber = `DEMO-BILL-${(seed % 1_000_000).toString().padStart(6, '0')}`;
  const customerName = 'Demo Customer';
  const accountLabel =
    category.id === 'credit-card'
      ? `Card •••• ${account}`
      : primaryField.key === 'account' && (category.id === 'mobile-prepaid' || category.id === 'mobile-postpaid' || category.id === 'fastag')
        ? account
        : maskTail(account);

  switch (category.amountMode) {
    case 'credit-card': {
      const total = between(seed, 3000, 48000);
      const minimum = roundMoney(Math.max(100, total * 0.05));
      return {
        customerName,
        accountLabel,
        amountDue: total,
        minimumDue: minimum,
        lines: [
          { label: 'Statement date', value: billDate },
          { label: 'Due date', value: dueDate },
          { label: 'Minimum due', value: formatRupees(minimum) },
        ],
      };
    }
    case 'plans':
      return {
        customerName,
        accountLabel,
        amountDue: null,
        plans: DEMO_PLANS,
        lines: [
          { label: 'Operator', value: input.biller },
          { label: 'Circle', value: 'Telangana (sample)' },
        ],
      };
    case 'custom':
      return category.id === 'fastag'
        ? {
            customerName,
            accountLabel,
            amountDue: null,
            suggestedAmounts: [200, 500, 1000, 2000],
            lines: [
              { label: 'Tag balance', value: formatRupees(between(seed, 40, 900, true)) },
              { label: 'Vehicle class', value: 'Car / Jeep / Van' },
            ],
          }
        : {
            customerName,
            accountLabel,
            amountDue: null,
            suggestedAmounts: [250, 350, 500, 1000],
            lines: [
              { label: 'Current pack', value: 'Sample Family Pack' },
              { label: 'Monthly charge', value: formatRupees(between(seed, 249, 649, true)) },
              { label: 'Next recharge by', value: dueDate },
            ],
          };
    default: {
      const ranges: Record<string, [number, number]> = {
        electricity: [250, 4800],
        'loan-repayment': [2500, 25000],
        water: [120, 1200],
        gas: [300, 1800],
        broadband: [399, 1499],
        'mobile-postpaid': [299, 1199],
        'cable-tv': [250, 600],
      };
      const [min, max] = ranges[category.id] ?? [100, 1000];
      const amount = between(seed, min, max, category.id === 'loan-repayment');
      const lines = [
        { label: category.id === 'loan-repayment' ? 'EMI number' : 'Bill number', value: billNumber },
        { label: category.id === 'loan-repayment' ? 'EMI date' : 'Bill date', value: billDate },
        { label: 'Due date', value: dueDate },
      ];
      if (category.id === 'electricity') lines.push({ label: 'Units consumed', value: `${between(seed, 80, 620, true)} kWh` });
      return { customerName, accountLabel, amountDue: amount, lines };
    }
  }
}

export async function payBill(input: {
  categoryId: BbpsCategoryId;
  biller: string;
  values: Record<string, string>;
  bill: FetchedBill;
  amount: number;
  method: BillPaymentMethod;
  /** DEMO ONLY: lets a reviewer see the failure state. Ignored by the real API. */
  simulateFailure?: boolean;
}): Promise<BillReceipt> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  const category = checkInput(input.categoryId, input.biller, input.values);
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw new PaymentError('Enter an amount to pay.');
  await demoDelay(1200);
  const failureReason = input.simulateFailure ? `${input.biller} did not confirm the payment (demo). No money was taken.` : undefined;
  if (input.method === 'wallet') {
    // Checks the balance and records the payment (or the failed attempt) in the wallet activity.
    payFromWallet({ amount: input.amount, detail: `${category.label} · ${input.biller}`, failureReason });
  }
  return {
    status: failureReason ? 'failed' : 'success',
    bbpsReference: nextRef('DEMO-BBPS-'),
    transactionId: nextRef('DEMO-TXN-'),
    paidAt: new Date().toISOString(),
    amount: input.amount,
    categoryLabel: category.label,
    biller: input.biller,
    customerName: input.bill.customerName,
    accountLabel: input.bill.accountLabel,
    method: input.method,
    failureReason,
  };
}
