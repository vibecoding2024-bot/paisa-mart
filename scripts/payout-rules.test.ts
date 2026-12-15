import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_PAYOUT_CONFIG as D, PayoutRuleError, calculatePayout, calculateTds, financialYear, formatBps, formatPaise,
  motorDeductionBps, mulBps, netPayablePaise, normalizePayeePhone, paisamartRevenuePaise, parsePercent, parseRupees,
  parseSignedRupees, referralCapAllows, validatePayoutConfig, type PayoutConfig,
} from '../mobile/src/lib/payout-rules';

const rupees = (paise: number) => formatPaise(paise);
const calc = (product: Parameters<typeof calculatePayout>[0], input: Parameters<typeof calculatePayout>[1], config: PayoutConfig = D) =>
  calculatePayout(product, input, config);

test('backend and mobile copies of the payout rules are byte-identical', () => {
  const mobile = readFileSync(new URL('../mobile/src/lib/payout-rules.ts', import.meta.url));
  const backend = readFileSync(new URL('../backend/src/lib/payout-rules.ts', import.meta.url));
  expect(backend.equals(mobile)).toBe(true);
});

test('fixed-amount payouts: the partner sees the remainder, admin sees the payout separately', () => {
  const bank = calc('bank-accounts', { baseAmount: '1000' });
  expect([rupees(bank.customerPaise), rupees(bank.paisamartPaise)]).toEqual(['750.00', '250.00']);
  expect(bank.commissionPaise).toBe(100000);
  const home = calc('home-loans', { baseAmount: '100000' });
  expect([rupees(home.customerPaise), rupees(home.paisamartPaise)]).toEqual(['99700.00', '300.00']);
  for (const product of ['personal-loans', 'business-loans'] as const) {
    const result = calc(product, { baseAmount: '100000' });
    expect([rupees(result.customerPaise), rupees(result.paisamartPaise)]).toEqual(['98500.00', '1500.00']);
    expect(result.commissionPaise).toBeNull();
  }
  expect(() => calc('bank-accounts', { baseAmount: '249.99' })).toThrow(PayoutRuleError);
  expect(rupees(calc('bank-accounts', { baseAmount: '250' }).customerPaise)).toBe('0.00');
});

test('Insta Loan: 2.00% total minus 0.40% deduction leaves the partner 1.60%', () => {
  const insta = calc('insta-loans', { baseAmount: '100000' });
  expect([insta.totalBps, insta.deductBps, insta.customerBps]).toEqual([200, 40, 160]);
  expect(formatBps(insta.customerBps!)).toBe('1.60');
  expect([rupees(insta.customerPaise), rupees(insta.paisamartPaise), rupees(insta.commissionPaise!)]).toEqual(['1600.00', '400.00', '2000.00']);
  expect(calc('insta-loans', { baseAmount: '100000', totalRatePercent: '2.5' }).customerBps).toBe(210);
  expect(() => calc('insta-loans', { baseAmount: '100000', totalRatePercent: '0.39' })).toThrow(PayoutRuleError);
});

test('Vehicle Loan: partner payout is 0.4% (New) or 1% (Used) of the disbursed amount, no separate deduction', () => {
  const fresh = calc('vehicle-loans', { baseAmount: '100000', vehicleCondition: 'New Vehicle' });
  const used = calc('vehicle-loans', { baseAmount: '100000', vehicleCondition: 'Used Vehicle' });
  expect([rupees(fresh.customerPaise), rupees(used.customerPaise)]).toEqual(['400.00', '1000.00']);
  expect([fresh.paisamartPaise, used.paisamartPaise, fresh.commissionPaise]).toEqual([0, 0, null]);
  expect(() => calc('vehicle-loans', { baseAmount: '100000' })).toThrow('Select New Vehicle or Used Vehicle');
  const edited = { ...D, vehicle: { newBps: 50, usedBps: 125 } };
  expect(rupees(calc('vehicle-loans', { baseAmount: '100000', vehicleCondition: 'Used Vehicle' }, edited).customerPaise)).toBe('1250.00');
});

test('Motor slab boundaries at exactly 15, 20 and 30 and just above each', () => {
  const cases: [string, number, string][] = [
    ['10', 500, '5.00'], ['15', 500, '10.00'], ['15.00', 500, '10.00'], ['15.01', 700, '8.01'],
    ['20', 700, '13.00'], ['20.00', 700, '13.00'], ['20.01', 800, '12.01'],
    ['30', 800, '22.00'], ['30.00', 800, '22.00'], ['30.01', 1000, '20.01'], ['35', 1000, '25.00'], ['5', 500, '0.00'],
  ];
  for (const [total, deduct, partner] of cases) {
    expect(motorDeductionBps(parsePercent(total), D.motorSlabs)).toBe(deduct);
    const result = calc('motor-insurance', { baseAmount: '10000', totalRatePercent: total });
    expect([result.deductBps, formatBps(result.customerBps!)]).toEqual([deduct, partner]);
  }
  const motor = calc('motor-insurance', { baseAmount: '10000', totalRatePercent: '18' });
  expect([rupees(motor.customerPaise), rupees(motor.paisamartPaise), rupees(motor.commissionPaise!)]).toEqual(['1100.00', '700.00', '1800.00']);
  expect(() => calc('motor-insurance', { baseAmount: '10000', totalRatePercent: '4.99' })).toThrow(PayoutRuleError);
  expect(() => calc('motor-insurance', { baseAmount: '10000' })).toThrow('total commission percentage');
});

test('Health: 15% minus 5% leaves the partner 10% of the net premium excluding GST', () => {
  const health = calc('health-insurance', { baseAmount: '10000' });
  expect([health.customerBps, rupees(health.customerPaise), rupees(health.paisamartPaise)]).toEqual([1000, '1000.00', '500.00']);
});

test('Life: partner payout is the partner share of the commission received, not of the premium', () => {
  // Premium 1,00,000; commission 25% = 25,000; partner share 20% → 5,000; Paisa-Mart revenue 20,000.
  const life = calc('life-insurance', { commissionReceived: '25000' });
  expect([rupees(life.customerPaise), rupees(life.paisamartPaise), life.customerBps]).toEqual(['5000.00', '0.00', 2000]);
  expect(rupees(paisamartRevenuePaise(life.commissionPaise, life.customerPaise)!)).toBe('20000.00');
  const edited = { ...D, life: { partnerShareBps: 2500, deductBps: 500 } };
  const result = calc('life-insurance', { commissionReceived: '25000' }, edited);
  expect([rupees(result.customerPaise), rupees(result.paisamartPaise)]).toEqual(['5000.00', '1250.00']);
  expect(() => calc('life-insurance', {})).toThrow('Commission received');
});

test('Credit Cards stay manual; Paisa-Mart revenue is null until commission is entered', () => {
  expect(() => calc('credit-cards', { baseAmount: '1000' })).toThrow('entered manually');
  expect(paisamartRevenuePaise(null, 500000)).toBeNull();
  expect(paisamartRevenuePaise(2500000, null)).toBeNull();
  expect(rupees(paisamartRevenuePaise(2500000, 500000)!)).toBe('20000.00');
  expect(rupees(paisamartRevenuePaise(100000, 150000)!)).toBe('-500.00');
});

const tds = (payout: string, prior = '0', priorTds = '0', panOnFile = true) => calculateTds({
  payoutPaise: parseRupees(payout), priorFyGrossPaise: parseRupees(prior), priorFyTdsPaise: parseRupees(priorTds), panOnFile, tds: D.tds,
});

test('TDS threshold: 19,999 and 20,000 → no TDS; 20,001 → whole-year catch-up at 2% (20% without PAN)', () => {
  expect(tds('19999').tdsPaise).toBe(0);
  expect(tds('20000').tdsPaise).toBe(0);
  expect(rupees(tds('20001').tdsPaise)).toBe('400.02');
  expect(rupees(tds('20001', '0', '0', false).tdsPaise)).toBe('4000.20');
  expect(tds('19999', '0', '0', false).tdsPaise).toBe(0);
  expect(tds('20000', '0', '0', false).tdsPaise).toBe(0);
  // Cumulative: earlier untaxed payouts are taxed when a later payout crosses the threshold.
  expect(tds('1000', '19000').tdsPaise).toBe(0);
  expect(rupees(tds('1001', '19000').tdsPaise)).toBe('400.02');
  // Without PAN the 20% catch-up (4,000.20) exceeds this 1,001 payout, so it is capped at the payout...
  expect(rupees(tds('1001', '19000', '0', false).tdsPaise)).toBe('1001.00');
  // ...and the 2,999.20 balance is withheld from the next payout.
  expect(rupees(tds('5000', '20001', '1001', false).tdsPaise)).toBe('3999.20');
  expect(tds('1', '19999').tdsPaise).toBe(0);
  // Catch-up never exceeds the payout; the remainder is withheld from the next payout.
  expect(rupees(tds('2', '19999').tdsPaise)).toBe('2.00');
  expect(rupees(tds('1000', '20001', '2').tdsPaise)).toBe('418.02');
  // After the threshold, each payout carries its own share.
  expect(rupees(tds('10000', '30000', '600').tdsPaise)).toBe('200.00');
  const result = tds('20001');
  expect([result.rateBps, result.fyTotalPaise, result.thresholdCrossed]).toEqual([200, 2000100, true]);
  expect(rupees(netPayablePaise(parseRupees('20001'), result.tdsPaise))).toBe('19600.98');
});

test("the PDF's 10,000 / 500 / 9,500 example holds at a 5% rate once the threshold has passed", () => {
  const result = calculateTds({ payoutPaise: 1000000, priorFyGrossPaise: 2500000, priorFyTdsPaise: 125000, panOnFile: true, tds: { ...D.tds, rateBps: 500 } });
  expect(rupees(result.tdsPaise)).toBe('500.00');
  expect(rupees(netPayablePaise(1000000, result.tdsPaise))).toBe('9500.00');
});

test('financial years run 1 April – 31 March in India time', () => {
  expect(financialYear('2027-03-31T18:29:59.999Z')).toBe('2026-27'); // 31 Mar 23:59:59 IST
  expect(financialYear('2027-03-31T18:30:00.000Z')).toBe('2027-28'); // 1 Apr 00:00 IST
  expect(financialYear('2026-04-01T00:00:00+05:30')).toBe('2026-27');
  expect(financialYear('2026-12-13T10:00:00Z')).toBe('2026-27');
  expect(financialYear('2099-06-01T00:00:00Z')).toBe('2099-00');
});

test('referral cap: the 50th bonus is allowed, the 51st is not', () => {
  expect(D.referral).toEqual({ bonusPaise: 50000, yearlyCap: 50 });
  expect(referralCapAllows(49, 50)).toBe(true);
  expect(referralCapAllows(50, 50)).toBe(false);
});

test('amount, rate and phone parsing is strict and rounding is half-up to the paisa', () => {
  expect(parseRupees('1234.5')).toBe(123450);
  for (const bad of ['-1', '1.001', '01', '1e3', ' 1', '1,000', '', '1000000000000']) expect(() => parseRupees(bad)).toThrow(PayoutRuleError);
  expect(parseSignedRupees('-12.5')).toBe(-1250);
  expect(() => parseSignedRupees('-0')).toThrow(PayoutRuleError);
  expect(parsePercent('0.4')).toBe(40);
  expect(() => parsePercent('100.01')).toThrow(PayoutRuleError);
  expect(mulBps(1, 5000)).toBe(1); // 0.5 paisa rounds up
  expect(mulBps(1, 4999)).toBe(0);
  expect(mulBps(99999999999999, 10000)).toBe(99999999999999);
  expect(formatPaise(-5)).toBe('-0.05');
  expect(normalizePayeePhone('+91 98765 43210')).toBe('9876543210');
  expect(normalizePayeePhone('919876543210')).toBe('9876543210');
  expect(normalizePayeePhone('12345')).toBeNull();
});

test('configuration validation keeps rules consistent', () => {
  expect(validatePayoutConfig(structuredClone(D))).toEqual(D);
  const broken = (change: (c: any) => void) => { const c: any = structuredClone(D); change(c); return () => validatePayoutConfig(c); };
  expect(broken(c => { c.insta.deductBps = 300; })).toThrow(PayoutRuleError);
  expect(broken(c => { c.motorSlabs[1].upToBps = 1000; })).toThrow('increase');
  expect(broken(c => { c.motorSlabs[3].upToBps = 4000; })).toThrow('open-ended');
  expect(broken(c => { c.tds.rateBps = 10001; })).toThrow(PayoutRuleError);
  expect(broken(c => { c.referral.yearlyCap = 1.5; })).toThrow(PayoutRuleError);
  expect(broken(c => { c.life.deductBps = 2500; })).toThrow(PayoutRuleError);
});
