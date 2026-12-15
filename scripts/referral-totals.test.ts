import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { REFERRAL_BONUS_PRODUCT_TYPE, withoutReferralBonuses } from '../mobile/src/lib/customer-payout-filter';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('referral bonuses are removed from the list Home and Earnings total; product payouts are kept', () => {
  const payouts = [
    { referenceNumber: 'BL-1', productType: 'business-loan', customerAmount: '1500.00' },
    { referenceNumber: 'RB-1', productType: REFERRAL_BONUS_PRODUCT_TYPE, customerAmount: '500.00' },
    { referenceNumber: 'LI-1', productType: 'life-insurance', customerAmount: '5000.00' },
  ];
  expect(withoutReferralBonuses(payouts).map(p => p.referenceNumber)).toEqual(['BL-1', 'LI-1']);
  expect(withoutReferralBonuses([payouts[1]])).toEqual([]);
  expect(withoutReferralBonuses([])).toEqual([]);
  expect(payouts).toHaveLength(3); // input is not mutated
});

test('Home and Earnings use the default (bonuses excluded); only "My eligible payouts" opts in', () => {
  const hook = read('../mobile/src/lib/customer-payout-api.ts');
  expect(hook).toContain('select: options?.includeReferralBonuses ? undefined : withoutReferralBonuses');
  for (const screen of ['../mobile/src/app/(tabs)/index.tsx', '../mobile/src/app/(tabs)/earnings.tsx']) {
    const source = read(screen);
    expect(source).toContain('useApprovedPayouts()');
    expect(source).not.toContain('includeReferralBonuses');
  }
  expect(read('../mobile/src/app/customer-payouts.tsx')).toContain('useApprovedPayouts({ includeReferralBonuses: true })');
});
