import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { formatInr, formatInrPaise, groupIndianDigits } from '../mobile/src/lib/format-inr';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('formatInr groups rupee amounts the Indian way, like the Home total', () => {
  expect(formatInr('5000.00')).toBe('₹5,000.00');
  expect(formatInr('25000')).toBe('₹25,000.00');
  expect(formatInr('500.5')).toBe('₹500.50');
  expect(formatInr('999.99')).toBe('₹999.99');
  expect(formatInr('0.00')).toBe('₹0.00');
  expect(formatInr('100000.00')).toBe('₹1,00,000.00');
  expect(formatInr('2500000.00')).toBe('₹25,00,000.00');
  expect(formatInr('123456789.10')).toBe('₹12,34,56,789.10');
  expect(formatInr('007.00')).toBe('₹7.00');
});

test('formatInr keeps a negative sign (manual revenue) and never turns zero negative', () => {
  expect(formatInr('-1500.50')).toBe('-₹1,500.50');
  expect(formatInr('-0.00')).toBe('₹0.00');
});

test('formatInr shows unexpected input unchanged instead of hiding it', () => {
  expect(formatInr('abc')).toBe('₹abc');
  expect(formatInr('1,000.00')).toBe('₹1,000.00');
  expect(formatInr(null)).toBe('₹');
});

test('formatInrPaise and groupIndianDigits', () => {
  expect(formatInrPaise(500000)).toBe('₹5,000.00');
  expect(formatInrPaise(0)).toBe('₹0.00');
  expect(formatInrPaise(-150050)).toBe('-₹1,500.50');
  expect(groupIndianDigits('1234567')).toBe('12,34,567');
  expect(groupIndianDigits('999')).toBe('999');
});

test('payout screens format amounts with formatInr instead of printing raw server values', () => {
  const screens = {
    '../mobile/src/app/customer-payouts.tsx': 'formatInr(item.customerAmount)',
    '../mobile/src/components/AdminPayoutPanels.tsx': "value === null ? 'Not entered' : formatInr(value)",
    '../mobile/src/app/admin/(dashboard)/home-loans.tsx': 'formatInr(row.payout.customerAmount)',
  };
  for (const [path, usage] of Object.entries(screens)) {
    const source = read(path);
    expect(source).toContain("from '@/lib/format-inr'");
    expect(source).toContain(usage);
    // No ungrouped amounts: neither `₹{amount}` in JSX nor `'₹' + amount` / `'… ₹' + amount` concatenation
    // (the Home Loan screen's whole-rupee helper, '₹' + BigInt(v).toLocaleString('en-IN'), is already grouped).
    expect(source).not.toMatch(/₹\{/);
    expect(source).not.toMatch(/₹' \+ (?!BigInt\([^)]*\)\.toLocaleString\('en-IN'\))/);
  }
  // Home and Earnings totals share the same grouping.
  expect(read('../mobile/src/lib/customer-payout-api.ts')).toContain('return formatInrPaise(paise);');
});
