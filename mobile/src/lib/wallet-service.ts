/**
 * Wallet service: PLACEHOLDER / MOCK IMPLEMENTATION.
 *
 * No wallet backend or licensed wallet (PPI) partner is connected yet. See lib/payments-core.ts:
 *  - demo builds: the functions below work on SAMPLE DATA kept in memory (reset when the app reloads).
 *    Nothing is sent to any server, no bank or card is charged, and no money moves.
 *  - production builds: every function rejects with ServiceNotLiveError.
 *
 * To go live, replace each function body with a call to the partner API through lib/api-base (never a
 * hard-coded URL) and keep the same signatures; the screens need no other change.
 * Bank accounts must then be stored and verified server-side (encrypted, penny-drop verified), never on the device.
 */
import { useQuery, type QueryClient } from '@tanstack/react-query';
import {
  PAYMENTS_MODE,
  PaymentError,
  assertDemoMode,
  demoDelay,
  endOfDay,
  formatRupees,
  isValidAccountNumber,
  isValidIfsc,
  isValidPersonName,
  isValidUpiId,
  roundMoney,
  startOfDay,
} from './payments-core';

export type WalletTxKind =
  | 'add_money'
  | 'add_money_qr'
  | 'add_money_card'
  | 'withdraw_upi'
  | 'withdraw_bank'
  | 'bill_payment';
export type WalletTxStatus = 'success' | 'pending' | 'failed';

export interface WalletTransaction {
  id: string;
  kind: WalletTxKind;
  direction: 'credit' | 'debit';
  amount: number;
  /** Charged on top of the amount (card top-ups). It does not change the wallet balance. */
  fee: number;
  status: WalletTxStatus;
  title: string;
  detail: string;
  createdAt: string;
  reference: string;
  failureReason?: string;
}

export interface WalletSummary {
  balance: number;
  updatedAt: string;
}

export interface BankAccount {
  id: string;
  holderName: string;
  bankName: string;
  /** Only the last four digits are kept; the full number is never stored. */
  accountLast4: string;
  ifsc: string;
}

export type AddMoneyMethod = 'upi' | 'debit_card' | 'net_banking';

export const ADD_MONEY_METHOD_LABELS: Record<AddMoneyMethod, string> = {
  upi: 'UPI',
  debit_card: 'Debit card',
  net_banking: 'Net banking',
};

/** DEMO limits. The real limits come from the wallet partner and the customer's KYC level. */
export const WALLET_LIMITS = { addMin: 10, addMax: 50000, withdrawMin: 10, withdrawMax: 25000 } as const;
/** DEMO fee only, to show how a card convenience fee would appear. Not a real price. */
export const DEMO_CARD_FEE_PERCENT = 2;

export const TX_KIND_LABELS: Record<WalletTxKind, string> = {
  add_money: 'Money added',
  add_money_qr: 'Added via QR',
  add_money_card: 'Added via credit card',
  withdraw_upi: 'Withdrawal to UPI',
  withdraw_bank: 'Withdrawal to bank',
  bill_payment: 'Bill payment',
};

export interface SupportTicket {
  ticketId: string;
  createdAt: string;
}

export interface QrTopUp {
  requestId: string;
  amount: number;
  /** DEMO payload: deliberately NOT a UPI payment string, so no payment app can pay it. */
  qrText: string;
  expiresAt: string;
}

const SERVICE = 'The wallet';
const DAY = 86_400_000;
let sequence = 0;
const nextId = (prefix: string) => `${prefix}${Date.now().toString(36).toUpperCase()}${(++sequence).toString(36).toUpperCase()}`;

const IFSC_BANKS: Record<string, string> = {
  SBIN: 'State Bank of India',
  HDFC: 'HDFC Bank',
  ICIC: 'ICICI Bank',
  UTIB: 'Axis Bank',
  KKBK: 'Kotak Mahindra Bank',
  PUNB: 'Punjab National Bank',
  BARB: 'Bank of Baroda',
  CNRB: 'Canara Bank',
  UBIN: 'Union Bank of India',
  IDFB: 'IDFC FIRST Bank',
  YESB: 'Yes Bank',
  INDB: 'IndusInd Bank',
};
export const bankNameFromIfsc = (ifsc: string) => IFSC_BANKS[ifsc.trim().toUpperCase().slice(0, 4)] ?? `Bank (${ifsc.trim().toUpperCase().slice(0, 4)})`;

// ─── Demo ledger (sample data, memory only) ─────────────────────────────────

interface Ledger {
  transactions: WalletTransaction[];
  banks: BankAccount[];
  qrRequests: Map<string, QrTopUp>;
}

function sampleTransactions(now: number): WalletTransaction[] {
  const at = (daysAgo: number, hour: number) => {
    const date = new Date(now - daysAgo * DAY);
    date.setHours(hour, (daysAgo * 7) % 60, 0, 0);
    return date.toISOString();
  };
  const tx = (
    daysAgo: number,
    hour: number,
    kind: WalletTxKind,
    direction: 'credit' | 'debit',
    amount: number,
    detail: string,
    status: WalletTxStatus = 'success',
    fee = 0,
  ): WalletTransaction => ({
    id: nextId('demo-tx-'),
    kind,
    direction,
    amount,
    fee,
    status,
    title: TX_KIND_LABELS[kind],
    detail,
    createdAt: at(daysAgo, hour),
    reference: nextId('DEMO'),
    failureReason: status === 'failed' ? 'Declined by the bank (sample)' : undefined,
  });
  return [
    tx(1, 18, 'bill_payment', 'debit', 2340, 'Electricity · TGSPDCL'),
    tx(2, 10, 'add_money', 'credit', 5000, 'Added via UPI'),
    tx(6, 20, 'bill_payment', 'debit', 599, 'Mobile recharge · Airtel'),
    tx(9, 12, 'add_money_card', 'credit', 10000, 'Card payment', 'success', 200),
    tx(12, 16, 'withdraw_bank', 'debit', 3000, 'State Bank of India •••• 4321'),
    tx(19, 11, 'add_money_qr', 'credit', 2000, 'Scanned QR'),
    tx(25, 15, 'withdraw_upi', 'debit', 1500, 'demo@upi', 'failed'),
    tx(40, 9, 'bill_payment', 'debit', 8000, 'Credit card bill · HDFC Bank'),
    tx(45, 13, 'add_money', 'credit', 15000, 'Added via net banking'),
  ];
}

function createLedger(): Ledger {
  return {
    transactions: sampleTransactions(Date.now()),
    banks: [{ id: 'demo-bank-1', holderName: 'Demo Customer', bankName: 'State Bank of India', accountLast4: '4321', ifsc: 'SBIN0001234' }],
    qrRequests: new Map(),
  };
}

let ledger = createLedger();

/** Test helper: restores the sample data. */
export function resetDemoWallet(): void {
  ledger = createLedger();
}

/** Balance = successful credits minus successful debits. Fees are paid on top and do not reduce it. */
function currentBalance(): number {
  return roundMoney(
    ledger.transactions.reduce((sum, tx) => {
      if (tx.status !== 'success') return sum;
      return tx.direction === 'credit' ? sum + tx.amount : sum - tx.amount;
    }, 0),
  );
}

function record(input: Omit<WalletTransaction, 'id' | 'createdAt' | 'reference' | 'status' | 'failureReason'>, failureReason?: string): WalletTransaction {
  const tx: WalletTransaction = {
    ...input,
    id: nextId('demo-tx-'),
    createdAt: new Date().toISOString(),
    reference: nextId('DEMO'),
    status: failureReason ? 'failed' : 'success',
    failureReason,
  };
  ledger.transactions = [tx, ...ledger.transactions];
  return tx;
}

function checkAmount(amount: number, min: number, max: number) {
  if (!Number.isFinite(amount) || amount < min || amount > max) {
    throw new PaymentError(`Enter an amount between ${formatRupees(min, 0)} and ${formatRupees(max, 0)}.`);
  }
}

function checkBalance(amount: number) {
  const balance = currentBalance();
  if (amount > balance) throw new PaymentError(`Not enough wallet balance. Available: ${formatRupees(balance)}.`);
}

// ─── Service functions ──────────────────────────────────────────────────────

export async function getWalletSummary(): Promise<WalletSummary> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  await demoDelay(450);
  return { balance: currentBalance(), updatedAt: new Date().toISOString() };
}

export interface TransactionQuery {
  from?: Date;
  to?: Date;
  limit?: number;
}

export async function listWalletTransactions(query: TransactionQuery = {}): Promise<WalletTransaction[]> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  await demoDelay(400);
  const from = query.from ? startOfDay(query.from).getTime() : -Infinity;
  const to = query.to ? endOfDay(query.to).getTime() : Infinity;
  const matching = ledger.transactions
    .filter((tx) => {
      const time = new Date(tx.createdAt).getTime();
      return time >= from && time <= to;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return query.limit ? matching.slice(0, query.limit) : matching;
}

interface Simulation {
  /** DEMO ONLY: lets a reviewer see the failure state. Ignored by the real API. */
  simulateFailure?: boolean;
}

export async function addMoney(input: { amount: number; method: AddMoneyMethod } & Simulation): Promise<WalletTransaction> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  checkAmount(input.amount, WALLET_LIMITS.addMin, WALLET_LIMITS.addMax);
  await demoDelay(900);
  return record(
    { kind: 'add_money', direction: 'credit', amount: input.amount, fee: 0, title: TX_KIND_LABELS.add_money, detail: `Added via ${ADD_MONEY_METHOD_LABELS[input.method]}` },
    input.simulateFailure ? 'Your bank declined the payment (demo). No money was taken.' : undefined,
  );
}

export async function createQrTopUp(input: { amount: number }): Promise<QrTopUp> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  checkAmount(input.amount, WALLET_LIMITS.addMin, WALLET_LIMITS.addMax);
  await demoDelay(700);
  const requestId = nextId('DEMOQR');
  const request: QrTopUp = {
    requestId,
    amount: input.amount,
    qrText: `PAISA-MART-DEMO|${requestId}|NOT-A-PAYMENT-QR`,
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  ledger.qrRequests.set(requestId, request);
  return request;
}

/** Demo: checking the status of a QR top-up marks it as paid (or failed, when simulating). */
export async function checkQrTopUp(input: { requestId: string } & Simulation): Promise<WalletTransaction> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  await demoDelay(900);
  const request = ledger.qrRequests.get(input.requestId);
  if (!request) throw new PaymentError('This QR code is no longer valid. Create a new one.');
  ledger.qrRequests.delete(input.requestId);
  const expired = Date.now() > new Date(request.expiresAt).getTime();
  return record(
    { kind: 'add_money_qr', direction: 'credit', amount: request.amount, fee: 0, title: TX_KIND_LABELS.add_money_qr, detail: 'Scanned QR' },
    expired ? 'The QR code expired before payment. No money was taken.' : input.simulateFailure ? 'No payment was received for this QR (demo).' : undefined,
  );
}

export const cardFeeFor = (amount: number) => roundMoney((amount * DEMO_CARD_FEE_PERCENT) / 100);

export async function addMoneyByCreditCard(input: { amount: number } & Simulation): Promise<WalletTransaction> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  checkAmount(input.amount, WALLET_LIMITS.addMin, WALLET_LIMITS.addMax);
  await demoDelay(1100);
  return record(
    { kind: 'add_money_card', direction: 'credit', amount: input.amount, fee: cardFeeFor(input.amount), title: TX_KIND_LABELS.add_money_card, detail: 'Card payment' },
    input.simulateFailure ? 'The card payment was not authorised (demo). Your card was not charged.' : undefined,
  );
}

export async function withdrawToUpi(input: { amount: number; upiId: string } & Simulation): Promise<WalletTransaction> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  checkAmount(input.amount, WALLET_LIMITS.withdrawMin, WALLET_LIMITS.withdrawMax);
  if (!isValidUpiId(input.upiId)) throw new PaymentError('Enter a valid UPI ID, like name@bank.');
  await demoDelay(900);
  checkBalance(input.amount);
  return record(
    { kind: 'withdraw_upi', direction: 'debit', amount: input.amount, fee: 0, title: TX_KIND_LABELS.withdraw_upi, detail: input.upiId.trim() },
    input.simulateFailure ? 'The UPI ID could not be reached (demo). Your balance is unchanged.' : undefined,
  );
}

export async function listBankAccounts(): Promise<BankAccount[]> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  await demoDelay(350);
  return [...ledger.banks];
}

export async function addBankAccount(input: { holderName: string; accountNumber: string; ifsc: string }): Promise<BankAccount> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  const ifsc = input.ifsc.trim().toUpperCase();
  if (!isValidPersonName(input.holderName)) throw new PaymentError('Enter the account holder name as printed by the bank.');
  if (!isValidAccountNumber(input.accountNumber)) throw new PaymentError('Enter a valid account number (9 to 18 digits).');
  if (!isValidIfsc(ifsc)) throw new PaymentError('Enter a valid IFSC, like SBIN0001234.');
  await demoDelay(800);
  const accountLast4 = input.accountNumber.trim().slice(-4);
  if (ledger.banks.some((bank) => bank.accountLast4 === accountLast4 && bank.ifsc === ifsc)) {
    throw new PaymentError('This bank account is already saved.');
  }
  const account: BankAccount = { id: nextId('demo-bank-'), holderName: input.holderName.trim(), bankName: bankNameFromIfsc(ifsc), accountLast4, ifsc };
  ledger.banks = [...ledger.banks, account];
  return account;
}

export async function withdrawToBank(input: { amount: number; accountId: string } & Simulation): Promise<WalletTransaction> {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  checkAmount(input.amount, WALLET_LIMITS.withdrawMin, WALLET_LIMITS.withdrawMax);
  const account = ledger.banks.find((bank) => bank.id === input.accountId);
  if (!account) throw new PaymentError('Choose a bank account.');
  await demoDelay(1000);
  checkBalance(input.amount);
  return record(
    { kind: 'withdraw_bank', direction: 'debit', amount: input.amount, fee: 0, title: TX_KIND_LABELS.withdraw_bank, detail: `${account.bankName} •••• ${account.accountLast4}` },
    input.simulateFailure ? 'The bank did not accept the transfer (demo). Your balance is unchanged.' : undefined,
  );
}

/** Used by the bill payment service when the customer pays from the wallet. */
export function payFromWallet(input: { amount: number; detail: string; failureReason?: string }): WalletTransaction {
  assertDemoMode(PAYMENTS_MODE, SERVICE);
  if (!input.failureReason) checkBalance(input.amount);
  return record({ kind: 'bill_payment', direction: 'debit', amount: input.amount, fee: 0, title: TX_KIND_LABELS.bill_payment, detail: input.detail }, input.failureReason);
}

export const SUPPORT_TOPICS = ['Money not added', 'Withdrawal delayed', 'Bill payment issue', 'Something else'] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export async function submitSupportRequest(input: { topic: SupportTopic; reference?: string; message: string }): Promise<SupportTicket> {
  assertDemoMode(PAYMENTS_MODE, 'Wallet support');
  if (input.message.trim().length < 15) throw new PaymentError('Describe the problem in at least 15 characters.');
  await demoDelay(800);
  return { ticketId: nextId('DEMO-SR-'), createdAt: new Date().toISOString() };
}

// ─── Statement file ─────────────────────────────────────────────────────────

/** A cell that a spreadsheet could run as a formula (=, +, -, @) is prefixed with ' to keep it text. */
function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV statement (opens in Excel or Google Sheets). Starts with a BOM so ₹ and names display correctly. */
export function buildStatementCsv(transactions: WalletTransaction[]): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const localTime = (iso: string) => {
    const date = new Date(iso);
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
  };
  const header = ['Date', 'Description', 'Details', 'Credit (INR)', 'Debit (INR)', 'Card fee (INR)', 'Status', 'Reference'];
  const rows = transactions.map((tx) => [
    localTime(tx.createdAt),
    tx.title,
    tx.detail,
    tx.direction === 'credit' ? tx.amount.toFixed(2) : '',
    tx.direction === 'debit' ? tx.amount.toFixed(2) : '',
    tx.fee > 0 ? tx.fee.toFixed(2) : '',
    tx.status,
    tx.reference,
  ]);
  return '﻿' + [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ─── React Query hooks ──────────────────────────────────────────────────────

export const walletKeys = {
  all: ['wallet'] as const,
  summary: ['wallet', 'summary'] as const,
  transactions: (query: TransactionQuery) =>
    ['wallet', 'transactions', query.from?.toDateString() ?? '', query.to?.toDateString() ?? '', query.limit ?? 0] as const,
  banks: ['wallet', 'banks'] as const,
};

export function useWalletSummary() {
  return useQuery({ queryKey: walletKeys.summary, queryFn: getWalletSummary, retry: false });
}

export function useWalletTransactions(query: TransactionQuery = {}) {
  return useQuery({ queryKey: walletKeys.transactions(query), queryFn: () => listWalletTransactions(query), retry: false });
}

export function useBankAccounts() {
  return useQuery({ queryKey: walletKeys.banks, queryFn: listBankAccounts, retry: false });
}

/** Refreshes balance, activity and saved accounts after any change. */
export function invalidateWallet(client: QueryClient) {
  return client.invalidateQueries({ queryKey: walletKeys.all });
}
