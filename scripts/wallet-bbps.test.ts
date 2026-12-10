import { beforeEach, describe, expect, test } from 'bun:test';
import {
  PAYMENTS_MODE,
  PaymentError,
  ServiceNotLiveError,
  assertDemoMode,
  formatRupees,
  isFlagOn,
  isValidIfsc,
  isValidMobile,
  isValidUpiId,
  parseAmount,
  parseDayInput,
  resolvePaymentsMode,
  validateAmount,
} from '../mobile/src/lib/payments-core';
import {
  addBankAccount,
  addMoney,
  addMoneyByCreditCard,
  buildStatementCsv,
  checkQrTopUp,
  createQrTopUp,
  getWalletSummary,
  listBankAccounts,
  listWalletTransactions,
  resetDemoWallet,
  withdrawToBank,
  withdrawToUpi,
  type WalletTransaction,
} from '../mobile/src/lib/wallet-service';
import { BBPS_CATEGORIES, fetchBill, getBbpsCategory, payBill, validateBbpsField } from '../mobile/src/lib/bbps-service';
import { PRODUCTION_API_ORIGIN } from '../mobile/src/lib/api-base';

const SLOW = 20_000; // the mock services simulate network time
const SAMPLE_BALANCE = 18061; // credits 32,000 minus successful debits 13,939 in the sample ledger

describe('payments mode', () => {
  test('production builds never run the mock services', () => {
    const productionHost = new URL(PRODUCTION_API_ORIGIN).hostname;
    const devOrigin = `https://dev.${productionHost}`;
    const local = 'http://127.0.0.1:4790';
    // Demo only for a test build, on a non-production API and website (the dev site, localhost, the native app).
    expect(resolvePaymentsMode({ isTestBuild: true, apiBase: devOrigin, webHost: `dev.${productionHost}` })).toBe('demo');
    expect(resolvePaymentsMode({ isTestBuild: true, apiBase: local, webHost: '127.0.0.1' })).toBe('demo');
    expect(resolvePaymentsMode({ isTestBuild: true, apiBase: devOrigin, webHost: null })).toBe('demo');
    // A production build, the production API or the production website always means not live.
    expect(resolvePaymentsMode({ isTestBuild: false, apiBase: local, webHost: '127.0.0.1' })).toBe('not-live');
    expect(resolvePaymentsMode({ isTestBuild: true, apiBase: `${PRODUCTION_API_ORIGIN}/`, webHost: null })).toBe('not-live');
    expect(resolvePaymentsMode({ isTestBuild: true, apiBase: local, webHost: productionHost })).toBe('not-live');
    expect(resolvePaymentsMode({ isTestBuild: true, apiBase: local, webHost: `WWW.${productionHost}` })).toBe('not-live');
    expect(() => assertDemoMode('not-live', 'The wallet')).toThrow(ServiceNotLiveError);
    expect(() => assertDemoMode('not-live', 'The wallet')).toThrow(/not live yet\. No money was moved/);
  });
  test('the test environment is a demo build', () => {
    expect(PAYMENTS_MODE).toBe('demo');
  });
  test('the Wallet/BBPS feature flag is off unless explicitly set to 1 or true', () => {
    for (const off of [undefined, '', '0', 'false', 'off', 'no', 'yes', ' ']) expect(isFlagOn(off)).toBe(false);
    for (const on of ['1', 'true', 'TRUE', ' true ', ' 1 ']) expect(isFlagOn(on)).toBe(true);
  });
});

describe('money helpers', () => {
  test('formats rupees with Indian digit grouping', () => {
    expect(formatRupees(12450.5)).toBe('₹12,450.50');
    expect(formatRupees(1234567)).toBe('₹12,34,567.00');
    expect(formatRupees(100000, 0)).toBe('₹1,00,000');
    expect(formatRupees(999)).toBe('₹999.00');
    expect(formatRupees(-2500, 0)).toBe('-₹2,500');
  });
  test('parses typed amounts strictly', () => {
    expect(parseAmount('500')).toBe(500);
    expect(parseAmount(' 499.50 ')).toBe(499.5);
    expect(parseAmount('1,000')).toBe(1000);
    for (const bad of ['', 'abc', '1.234', '-5', '1e3', '.5']) expect(parseAmount(bad)).toBeNull();
  });
  test('validates amount limits and balance', () => {
    expect(validateAmount('', { min: 10, max: 100 })).toBe('Enter an amount');
    expect(validateAmount('5', { min: 10, max: 100 })).toContain('minimum');
    expect(validateAmount('101', { min: 10, max: 100 })).toContain('maximum');
    expect(validateAmount('60', { min: 10, max: 100, balance: 50 })).toContain('Not enough wallet balance');
    expect(validateAmount('50', { min: 10, max: 100, balance: 50 })).toBeNull();
  });
  test('validates UPI IDs, IFSC codes, mobile numbers and dates', () => {
    expect(isValidUpiId('name.surname@okbank')).toBe(true);
    expect(isValidUpiId('no-at-sign')).toBe(false);
    expect(isValidIfsc('sbin0001234')).toBe(true);
    expect(isValidIfsc('SBIN1001234')).toBe(false);
    expect(isValidMobile('9876543210')).toBe(true);
    expect(isValidMobile('5876543210')).toBe(false);
    expect(parseDayInput('29-02-2028')?.getDate()).toBe(29);
    expect(parseDayInput('31-02-2026')).toBeNull();
    expect(parseDayInput('1/2/2026')?.getMonth()).toBe(1);
  });
});

describe('wallet mock service', () => {
  beforeEach(() => resetDemoWallet());

  test('add money raises the balance; a simulated failure leaves it unchanged', async () => {
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE);
    const ok = await addMoney({ amount: 500, method: 'upi' });
    expect(ok.status).toBe('success');
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE + 500);
    const failed = await addMoney({ amount: 700, method: 'net_banking', simulateFailure: true });
    expect(failed.status).toBe('failed');
    expect(failed.failureReason).toContain('No money was taken');
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE + 500);
  }, SLOW);

  test('rejects amounts outside the limits before recording anything', async () => {
    await expect(addMoney({ amount: 5, method: 'upi' })).rejects.toThrow(PaymentError);
    await expect(addMoney({ amount: 50001, method: 'upi' })).rejects.toThrow(PaymentError);
    expect((await listWalletTransactions()).length).toBe(9);
  }, SLOW);

  test('withdrawals cannot exceed the balance', async () => {
    await expect(withdrawToUpi({ amount: 20000, upiId: 'me@bank' })).rejects.toThrow(/Not enough wallet balance/);
    await expect(withdrawToUpi({ amount: 100, upiId: 'not-a-upi-id' })).rejects.toThrow(/valid UPI ID/);
    const sent = await withdrawToUpi({ amount: 1061, upiId: 'me@bank' });
    expect(sent.direction).toBe('debit');
    expect((await getWalletSummary()).balance).toBe(17000);
  }, SLOW);

  test('a saved bank account keeps only the last four digits', async () => {
    const account = await addBankAccount({ holderName: 'Ravi Kumar', accountNumber: '123456789012', ifsc: 'hdfc0000123' });
    expect(account).toMatchObject({ accountLast4: '9012', ifsc: 'HDFC0000123', bankName: 'HDFC Bank' });
    expect(JSON.stringify(await listBankAccounts())).not.toContain('123456789012');
    await expect(addBankAccount({ holderName: 'Ravi Kumar', accountNumber: '999956789012', ifsc: 'HDFC0000123' })).rejects.toThrow(/already saved/);
    await expect(addBankAccount({ holderName: 'Ravi Kumar', accountNumber: '12345', ifsc: 'HDFC0000123' })).rejects.toThrow(/9 to 18 digits/);
    const moved = await withdrawToBank({ amount: 3000, accountId: account.id });
    expect(moved.detail).toBe('HDFC Bank •••• 9012');
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE - 3000);
  }, SLOW);

  test('a card fee is paid on top and does not reduce the wallet balance', async () => {
    const tx = await addMoneyByCreditCard({ amount: 1000 });
    expect(tx.fee).toBe(20);
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE + 1000);
  }, SLOW);

  test('a QR top-up is credited once, then the QR can no longer be used', async () => {
    const qr = await createQrTopUp({ amount: 750 });
    expect(qr.qrText).toContain('NOT-A-PAYMENT-QR');
    expect(qr.qrText).not.toMatch(/^upi:/i);
    expect((await checkQrTopUp({ requestId: qr.requestId })).status).toBe('success');
    await expect(checkQrTopUp({ requestId: qr.requestId })).rejects.toThrow(/no longer valid/);
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE + 750);
  }, SLOW);

  test('statement filters by date range', async () => {
    const today = new Date();
    const lastWeek = await listWalletTransactions({ from: new Date(today.getTime() - 6 * 86_400_000), to: today });
    expect(lastWeek.map((tx) => tx.title)).toEqual(['Bill payment', 'Money added', 'Bill payment']);
    const everything = await listWalletTransactions();
    expect(everything.length).toBe(9);
    expect(everything[0].createdAt >= everything[8].createdAt).toBe(true);
  }, SLOW);
});

describe('statement CSV', () => {
  test('has a header, a BOM, and neutralises spreadsheet formulas', () => {
    const tx: WalletTransaction = {
      id: 'x',
      kind: 'withdraw_upi',
      direction: 'debit',
      amount: 1500,
      fee: 0,
      status: 'success',
      title: 'Withdrawal to UPI',
      detail: '=HYPERLINK("http://evil.example","click")',
      createdAt: new Date(2026, 11, 8, 16, 5).toISOString(),
      reference: 'DEMO123',
    };
    const csv = buildStatementCsv([tx]);
    expect(csv.startsWith('﻿Date,Description,Details,Credit (INR),Debit (INR)')).toBe(true);
    expect(csv).toContain('2026-12-08 16:05');
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    expect(csv).toContain(',,1500.00,');
  });
});

describe('BBPS mock service', () => {
  beforeEach(() => resetDemoWallet());

  test('shows the 11 services in the design order and grouping', () => {
    expect(BBPS_CATEGORIES.filter((c) => c.group === 'utilities').map((c) => c.label)).toEqual([
      'Electricity',
      'Credit Card Bill',
      'Loan Repayment',
      'Water',
      'Gas Bill',
      'FASTag Recharge',
      'Broadband / Landline',
      'DTH Recharge',
    ]);
    expect(BBPS_CATEGORIES.filter((c) => c.group === 'telecom').map((c) => c.label)).toEqual(['Mobile Recharge', 'Mobile Postpaid', 'Cable TV']);
  });

  test('validates consumer numbers per bill type', () => {
    const fastag = getBbpsCategory('fastag')!.fields[0];
    expect(validateBbpsField(fastag, 'ts 09 ab 1234')).toBeNull();
    expect(validateBbpsField(fastag, 'TS09')).toContain('vehicle number');
    const card = getBbpsCategory('credit-card')!;
    expect(validateBbpsField(card.fields[0], '12345')).toBe('Enter the last 4 digits');
    expect(validateBbpsField(card.fields[1], '9876543210')).toBeNull();
  });

  test('fetches the same sample bill for the same number, and reports a missing bill', async () => {
    const input = { categoryId: 'electricity' as const, biller: 'TGSPDCL (Telangana South)', values: { account: '1102345678' } };
    const first = await fetchBill(input);
    const second = await fetchBill(input);
    expect(first.amountDue).toBe(second.amountDue);
    expect(first.amountDue!).toBeGreaterThanOrEqual(250);
    expect(first.accountLabel).toBe('•••• 5678');
    await expect(fetchBill({ ...input, values: { account: '1102340000' } })).rejects.toThrow(/No bill was found/);
    await expect(fetchBill({ ...input, biller: 'Unknown board' })).rejects.toThrow(/Choose the electricity board/);
  }, SLOW);

  test('paying from the wallet debits it; a failed payment or UPI payment does not', async () => {
    const input = { categoryId: 'credit-card' as const, biller: 'HDFC Bank', values: { account: '4321', mobile: '9876543210' } };
    const bill = await fetchBill(input);
    expect(bill.minimumDue!).toBeCloseTo(Math.max(100, bill.amountDue! * 0.05), 1);
    const paid = await payBill({ ...input, bill, amount: 1000, method: 'wallet' });
    expect(paid.status).toBe('success');
    expect(paid.bbpsReference.startsWith('DEMO-BBPS-')).toBe(true);
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE - 1000);
    const failed = await payBill({ ...input, bill, amount: 1000, method: 'wallet', simulateFailure: true });
    expect(failed.status).toBe('failed');
    await payBill({ ...input, bill, amount: 1000, method: 'upi' });
    expect((await getWalletSummary()).balance).toBe(SAMPLE_BALANCE - 1000);
    await expect(payBill({ ...input, bill, amount: 999999, method: 'wallet' })).rejects.toThrow(/Not enough wallet balance/);
    const activity = await listWalletTransactions({ limit: 2 });
    expect(activity.map((tx) => [tx.kind, tx.status])).toEqual([
      ['bill_payment', 'failed'],
      ['bill_payment', 'success'],
    ]);
  }, SLOW);
});
