/**
 * Shared payout rules: pure functions, no imports.
 *
 * Two byte-identical copies are kept on purpose (the backend never imports mobile code at runtime):
 *   backend/src/lib/payout-rules.ts  and  mobile/src/lib/payout-rules.ts
 * scripts/payout-rules.test.ts fails if the copies differ.
 *
 * Units: money is integer paise and rates are integer basis points (1% = 100 bps).
 * Rounding: every rate multiplication rounds half-up to the nearest paisa.
 */

export type PayoutProduct =
  | 'home-loans'
  | 'business-loans'
  | 'personal-loans'
  | 'vehicle-loans'
  | 'bank-accounts'
  | 'credit-cards'
  | 'insta-loans'
  | 'health-insurance'
  | 'motor-insurance'
  | 'life-insurance';

export const PAYOUT_PRODUCTS: readonly PayoutProduct[] = [
  'home-loans', 'business-loans', 'personal-loans', 'vehicle-loans', 'bank-accounts',
  'credit-cards', 'insta-loans', 'health-insurance', 'motor-insurance', 'life-insurance',
];

/** Insurance payouts go only to the referring partner, never to the policy buyer (Insurance Act s.41). */
export const INSURANCE_PRODUCTS: readonly PayoutProduct[] = ['health-insurance', 'motor-insurance', 'life-insurance'];

/** Milestone at which a product's Customer Payout can be entered. */
export const PAYOUT_MILESTONE: Readonly<Record<PayoutProduct, string>> = {
  'home-loans': 'disbursed', 'business-loans': 'disbursed', 'personal-loans': 'disbursed', 'vehicle-loans': 'disbursed',
  'insta-loans': 'disbursed', 'bank-accounts': 'approved', 'credit-cards': 'approved',
  'health-insurance': 'approved', 'motor-insurance': 'approved', 'life-insurance': 'approved',
};

/** A referee's first Disbursed loan or first Card Activation creates the referral bonus. Insurance never qualifies. */
export const REFERRAL_QUALIFYING: Readonly<Record<string, string>> = {
  'home-loans': 'disbursed', 'business-loans': 'disbursed', 'personal-loans': 'disbursed',
  'vehicle-loans': 'disbursed', 'insta-loans': 'disbursed', 'credit-cards': 'approved',
};

export function isPayoutProduct(product: string): product is PayoutProduct {
  return (PAYOUT_PRODUCTS as readonly string[]).includes(product);
}
export function isInsuranceProduct(product: string): boolean {
  return (INSURANCE_PRODUCTS as readonly string[]).includes(product);
}

export class PayoutRuleError extends Error {}

export type MotorSlab = { upToBps: number | null; deductBps: number };
export type FixedPayoutProduct = 'bank-accounts' | 'home-loans' | 'personal-loans' | 'business-loans';
export type PayoutConfig = {
  fixedPayoutPaise: Record<FixedPayoutProduct, number>;
  insta: { totalBps: number; deductBps: number };
  vehicle: { newBps: number; usedBps: number };
  motorSlabs: MotorSlab[];
  health: { totalBps: number; deductBps: number };
  life: { partnerShareBps: number; deductBps: number };
  tds: { rateBps: number; noPanRateBps: number; thresholdPaise: number };
  referral: { bonusPaise: number; yearlyCap: number };
};

export const FIXED_PAYOUT_PRODUCTS: readonly FixedPayoutProduct[] = ['bank-accounts', 'home-loans', 'personal-loans', 'business-loans'];

/** Defaults until an administrator saves rates. Every value is editable in Admin → Settings → Config. */
export const DEFAULT_PAYOUT_CONFIG: PayoutConfig = {
  fixedPayoutPaise: { 'bank-accounts': 25000, 'home-loans': 30000, 'personal-loans': 150000, 'business-loans': 150000 },
  insta: { totalBps: 200, deductBps: 40 },
  vehicle: { newBps: 40, usedBps: 100 },
  motorSlabs: [
    { upToBps: 1500, deductBps: 500 },
    { upToBps: 2000, deductBps: 700 },
    { upToBps: 3000, deductBps: 800 },
    { upToBps: null, deductBps: 1000 },
  ],
  health: { totalBps: 1500, deductBps: 500 },
  life: { partnerShareBps: 2000, deductBps: 0 },
  tds: { rateBps: 200, noPanRateBps: 2000, thresholdPaise: 2000000 },
  referral: { bonusPaise: 50000, yearlyCap: 50 },
};

const AMOUNT = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const SIGNED_AMOUNT = /^-?(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const PERCENT = /^(0|[1-9]\d{0,2})(\.\d{1,2})?$/;
const MAX_PAISE = 99999999999999;

/** "1234.5" → 123450 paise. Non-negative, at most two decimals. */
export function parseRupees(value: string, label = 'Amount'): number {
  if (typeof value !== 'string' || !AMOUNT.test(value)) throw new PayoutRuleError(label + ': enter a non-negative amount with at most two decimal places');
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
/** Like parseRupees, but a leading minus is allowed (Paisa-Mart revenue can be negative). */
export function parseSignedRupees(value: string, label = 'Amount'): number {
  if (typeof value !== 'string' || !SIGNED_AMOUNT.test(value) || value === '-0') throw new PayoutRuleError(label + ': enter an amount with at most two decimal places');
  return value.startsWith('-') ? -parseRupees(value.slice(1), label) : parseRupees(value, label);
}
/** 123450 → "1234.50"; negative values keep their sign. */
export function formatPaise(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new PayoutRuleError('Invalid amount');
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return sign + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0');
}
/** "1.60" → 160 bps. 0 to 100.00 with at most two decimals. */
export function parsePercent(value: string, label = 'Rate'): number {
  if (typeof value !== 'string' || !PERCENT.test(value)) throw new PayoutRuleError(label + ': enter a percentage with at most two decimal places');
  const [whole, fraction = ''] = value.split('.');
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (bps > 10000) throw new PayoutRuleError(label + ': must not exceed 100%');
  return bps;
}
/** 160 → "1.60". */
export function formatBps(bps: number): string {
  return Math.floor(bps / 100) + '.' + String(bps % 100).padStart(2, '0');
}
/** paise × bps / 10000, rounded half-up to the nearest paisa. Both inputs must be non-negative integers. */
export function mulBps(paise: number, bps: number): number {
  if (!Number.isSafeInteger(paise) || !Number.isSafeInteger(bps) || paise < 0 || bps < 0) throw new PayoutRuleError('Invalid amount or rate');
  return Number((BigInt(paise) * BigInt(bps) + BigInt(5000)) / BigInt(10000));
}

/** 10-digit Indian mobile number from "+91…", "91…" or "…"; null if invalid. */
export function normalizePayeePhone(value: string): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : null;
}
/** Last 10 digits of a stored phone, for ownership comparisons. */
export function phoneKey(value: string): string {
  return String(value ?? '').replace(/\D/g, '').slice(-10);
}

/** Motor: up to 15% deduct 5; above 15 up to 20 deduct 7; above 20 up to 30 deduct 8; above 30 deduct 10 (defaults). */
export function motorDeductionBps(totalBps: number, slabs: MotorSlab[]): number {
  for (const slab of slabs) if (slab.upToBps === null || totalBps <= slab.upToBps) return slab.deductBps;
  throw new PayoutRuleError('No Motor slab covers this rate');
}

export type VehicleCondition = 'New Vehicle' | 'Used Vehicle';
export type PayoutCalculationInput = {
  /** Bank Account total amount; loan net disbursed amount; insurance net premium excluding GST. */
  baseAmount?: string;
  /** Total commission percentage: required for Motor, optional for Insta and Health (defaults from config). */
  totalRatePercent?: string;
  vehicleCondition?: VehicleCondition;
  /** Life: commission Paisa-Mart received for this policy. */
  commissionReceived?: string;
};
export type PayoutCalculation = {
  product: PayoutProduct;
  method: 'fixed' | 'rate' | 'motor-slab' | 'vehicle' | 'life-commission';
  basePaise: number;
  totalBps: number | null;
  deductBps: number | null;
  customerBps: number | null;
  fixedPayoutPaise: number | null;
  vehicleCondition: VehicleCondition | null;
  /** Partner (customer) payout. */
  customerPaise: number;
  /** Paisa-Mart deduction, shown to admin separately. */
  paisamartPaise: number;
  /** Commission implied by the rule (a suggestion for the admin-entered "commission received"); null if unknown. */
  commissionPaise: number | null;
};

export const PAYOUT_BASE_LABEL: Readonly<Record<PayoutProduct, string>> = {
  'bank-accounts': 'Total amount (₹)',
  'home-loans': 'Net disbursed amount (₹)',
  'personal-loans': 'Net disbursed amount (₹)',
  'business-loans': 'Net disbursed amount (₹)',
  'insta-loans': 'Net disbursed amount (₹)',
  'vehicle-loans': 'Disbursed amount (₹)',
  'credit-cards': '',
  'health-insurance': 'Net premium excl. GST (₹)',
  'motor-insurance': 'Net premium excl. GST (₹)',
  'life-insurance': 'Commission received (₹)',
};

function ratePayout(product: PayoutProduct, method: 'rate' | 'motor-slab', basePaise: number, totalBps: number, deductBps: number): PayoutCalculation {
  if (deductBps > totalBps) throw new PayoutRuleError('The total rate must be at least the ' + formatBps(deductBps) + '% deduction');
  const customerBps = totalBps - deductBps;
  const commissionPaise = mulBps(basePaise, totalBps);
  const customerPaise = mulBps(basePaise, customerBps);
  return {
    product, method, basePaise, totalBps, deductBps, customerBps, fixedPayoutPaise: null, vehicleCondition: null,
    customerPaise, paisamartPaise: commissionPaise - customerPaise, commissionPaise,
  };
}

/** Computes the partner payout and the Paisa-Mart deduction for one application. Credit Cards stay manual entry. */
export function calculatePayout(product: PayoutProduct, input: PayoutCalculationInput, config: PayoutConfig): PayoutCalculation {
  const base = () => parseRupees(input.baseAmount ?? '', PAYOUT_BASE_LABEL[product].replace(' (₹)', '') || 'Amount');
  switch (product) {
    case 'bank-accounts':
    case 'home-loans':
    case 'personal-loans':
    case 'business-loans': {
      const basePaise = base();
      const fixed = config.fixedPayoutPaise[product];
      if (fixed > basePaise) throw new PayoutRuleError('The ' + formatPaise(fixed) + ' payout cannot exceed the amount entered');
      return {
        product, method: 'fixed', basePaise, totalBps: null, deductBps: null, customerBps: null, fixedPayoutPaise: fixed,
        vehicleCondition: null, customerPaise: basePaise - fixed, paisamartPaise: fixed,
        commissionPaise: product === 'bank-accounts' ? basePaise : null,
      };
    }
    case 'insta-loans':
    case 'health-insurance': {
      const rule = product === 'insta-loans' ? config.insta : config.health;
      const total = input.totalRatePercent ? parsePercent(input.totalRatePercent, 'Total rate') : rule.totalBps;
      return ratePayout(product, 'rate', base(), total, rule.deductBps);
    }
    case 'motor-insurance': {
      if (!input.totalRatePercent) throw new PayoutRuleError('Enter the total commission percentage for this Motor policy');
      const total = parsePercent(input.totalRatePercent, 'Total rate');
      return ratePayout(product, 'motor-slab', base(), total, motorDeductionBps(total, config.motorSlabs));
    }
    case 'vehicle-loans': {
      const condition = input.vehicleCondition;
      if (condition !== 'New Vehicle' && condition !== 'Used Vehicle') throw new PayoutRuleError('Select New Vehicle or Used Vehicle');
      const basePaise = base();
      const customerBps = condition === 'New Vehicle' ? config.vehicle.newBps : config.vehicle.usedBps;
      return {
        product, method: 'vehicle', basePaise, totalBps: null, deductBps: null, customerBps, fixedPayoutPaise: null,
        vehicleCondition: condition, customerPaise: mulBps(basePaise, customerBps), paisamartPaise: 0, commissionPaise: null,
      };
    }
    case 'life-insurance': {
      const commissionPaise = parseRupees(input.commissionReceived ?? '', 'Commission received');
      const { partnerShareBps, deductBps } = config.life;
      if (deductBps > partnerShareBps) throw new PayoutRuleError('The Life deduction cannot exceed the partner share');
      const customerBps = partnerShareBps - deductBps;
      return {
        product, method: 'life-commission', basePaise: commissionPaise, totalBps: partnerShareBps, deductBps, customerBps,
        fixedPayoutPaise: null, vehicleCondition: null, customerPaise: mulBps(commissionPaise, customerBps),
        paisamartPaise: mulBps(commissionPaise, deductBps), commissionPaise,
      };
    }
    case 'credit-cards':
      throw new PayoutRuleError('Credit Card payouts are entered manually');
  }
}

/** Paisa-Mart revenue = commission received − partner payout (gross, before TDS). Null when either is not entered. */
export function paisamartRevenuePaise(commissionPaise: number | null, partnerPayoutPaise: number | null): number | null {
  return commissionPaise === null || partnerPayoutPaise === null ? null : commissionPaise - partnerPayoutPaise;
}

export type TdsResult = { tdsPaise: number; rateBps: number; fyTotalPaise: number; thresholdCrossed: boolean };
/**
 * TDS on a partner payout, whole-year catch-up: no TDS while the payee's financial-year total stays at or below the
 * threshold (₹20,000 by default). Once a payout takes the total past it, TDS is due on the ENTIRE year total, less TDS
 * already withheld this year, capped at this payout (any remainder is withheld from the next payout).
 * Rate: 2% with a PAN on file, 20% without (defaults).
 */
export function calculateTds(input: {
  payoutPaise: number;
  priorFyGrossPaise: number;
  priorFyTdsPaise: number;
  panOnFile: boolean;
  tds: PayoutConfig['tds'];
}): TdsResult {
  const fyTotalPaise = input.priorFyGrossPaise + input.payoutPaise;
  const rateBps = input.panOnFile ? input.tds.rateBps : input.tds.noPanRateBps;
  if (fyTotalPaise <= input.tds.thresholdPaise) return { tdsPaise: 0, rateBps, fyTotalPaise, thresholdCrossed: false };
  const due = mulBps(fyTotalPaise, rateBps);
  return { tdsPaise: Math.min(input.payoutPaise, Math.max(0, due - input.priorFyTdsPaise)), rateBps, fyTotalPaise, thresholdCrossed: true };
}

/** Net payable = payout − TDS. */
export function netPayablePaise(payoutPaise: number, tdsPaise: number): number {
  return payoutPaise - tdsPaise;
}

/** Indian financial year (1 April – 31 March, Asia/Kolkata) of an instant, e.g. "2026-27". */
export function financialYear(at: string | Date): string {
  const ms = typeof at === 'string' ? Date.parse(at) : at.getTime();
  if (!Number.isFinite(ms)) throw new PayoutRuleError('Invalid date');
  const ist = new Date(ms + 330 * 60000);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return start + '-' + String((start + 1) % 100).padStart(2, '0');
}

/** True while a referrer is below the yearly referral-bonus cap (cap = number of bonuses per financial year). */
export function referralCapAllows(countThisFy: number, yearlyCap: number): boolean {
  return countThisFy < yearlyCap;
}

function int(value: unknown, label: string, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new PayoutRuleError(label + ' is out of range');
  return value;
}
/** Validates a complete configuration (used by the API before saving and by the admin form). */
export function validatePayoutConfig(value: unknown): PayoutConfig {
  const v = value as PayoutConfig;
  if (!v || typeof v !== 'object') throw new PayoutRuleError('Payout configuration is required');
  const bps = (x: unknown, label: string) => int(x, label, 10000);
  const fixed = {} as Record<FixedPayoutProduct, number>;
  for (const product of FIXED_PAYOUT_PRODUCTS) fixed[product] = int(v.fixedPayoutPaise?.[product], 'Fixed payout for ' + product, MAX_PAISE);
  const pair = (rule: { totalBps: number; deductBps: number } | undefined, label: string) => {
    const totalBps = bps(rule?.totalBps, label + ' total rate'), deductBps = bps(rule?.deductBps, label + ' deduction');
    if (deductBps > totalBps) throw new PayoutRuleError(label + ' deduction cannot exceed its total rate');
    return { totalBps, deductBps };
  };
  if (!Array.isArray(v.motorSlabs) || v.motorSlabs.length < 1 || v.motorSlabs.length > 10) throw new PayoutRuleError('Motor slabs are required');
  const motorSlabs = v.motorSlabs.map((slab, index) => {
    const last = index === v.motorSlabs.length - 1;
    if (last ? slab?.upToBps !== null : slab?.upToBps === null) throw new PayoutRuleError('Only the last Motor slab is open-ended');
    return { upToBps: last ? null : bps(slab.upToBps, 'Motor slab limit'), deductBps: bps(slab?.deductBps, 'Motor slab deduction') };
  });
  for (let i = 1; i < motorSlabs.length - 1; i++)
    if ((motorSlabs[i]!.upToBps as number) <= (motorSlabs[i - 1]!.upToBps as number)) throw new PayoutRuleError('Motor slab limits must increase');
  const lifeShare = bps(v.life?.partnerShareBps, 'Life partner share'), lifeDeduct = bps(v.life?.deductBps, 'Life deduction');
  if (lifeDeduct > lifeShare) throw new PayoutRuleError('Life deduction cannot exceed the partner share');
  return {
    fixedPayoutPaise: fixed,
    insta: pair(v.insta, 'Insta Loan'),
    vehicle: { newBps: bps(v.vehicle?.newBps, 'New Vehicle rate'), usedBps: bps(v.vehicle?.usedBps, 'Used Vehicle rate') },
    motorSlabs,
    health: pair(v.health, 'Health'),
    life: { partnerShareBps: lifeShare, deductBps: lifeDeduct },
    tds: { rateBps: bps(v.tds?.rateBps, 'TDS rate'), noPanRateBps: bps(v.tds?.noPanRateBps, 'No-PAN TDS rate'), thresholdPaise: int(v.tds?.thresholdPaise, 'TDS threshold', MAX_PAISE) },
    referral: { bonusPaise: int(v.referral?.bonusPaise, 'Referral bonus', MAX_PAISE), yearlyCap: int(v.referral?.yearlyCap, 'Referral yearly cap', 100000) },
  };
}
