import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Circle, Landmark, Plus } from 'lucide-react-native';
import { ActionButton, Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import { AmountField, Card, ConfirmSheet, Field, FlowScreen, Notice, QuietButton, SectionTitle, useGoBack } from '@/components/payments/ui';
import { TransactionResult } from '@/components/payments/transactions';
import {
  ServiceNotLiveError,
  errorMessage,
  formatRupees,
  isValidAccountNumber,
  isValidIfsc,
  isValidPersonName,
  parseAmount,
  validateAmount,
} from '@/lib/payments-core';
import {
  WALLET_LIMITS,
  addBankAccount,
  invalidateWallet,
  useBankAccounts,
  useWalletSummary,
  withdrawToBank,
  type BankAccount,
  type WalletTransaction,
} from '@/lib/wallet-service';

interface NewAccount {
  holderName: string;
  accountNumber: string;
  confirmNumber: string;
  ifsc: string;
}
const EMPTY_ACCOUNT: NewAccount = { holderName: '', accountNumber: '', confirmNumber: '', ifsc: '' };

function validateNewAccount(account: NewAccount): Partial<Record<keyof NewAccount, string>> {
  const errors: Partial<Record<keyof NewAccount, string>> = {};
  if (!isValidPersonName(account.holderName)) errors.holderName = 'Enter the name exactly as the bank has it';
  if (!isValidAccountNumber(account.accountNumber)) errors.accountNumber = 'Account numbers have 9 to 18 digits';
  if (account.confirmNumber !== account.accountNumber) errors.confirmNumber = 'The account numbers do not match';
  if (!isValidIfsc(account.ifsc)) errors.ifsc = 'IFSC has 11 characters, like SBIN0001234';
  return errors;
}

export default function WithdrawToBankScreen() {
  const goBack = useGoBack('/wallet');
  const queryClient = useQueryClient();
  const summary = useWalletSummary();
  const banks = useBankAccounts();
  const balance = summary.data?.balance;
  const [accountId, setAccountId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newAccount, setNewAccount] = useState<NewAccount>(EMPTY_ACCOUNT);
  const [accountErrors, setAccountErrors] = useState<Partial<Record<keyof NewAccount, string>>>({});
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<{ amount?: string | null; account?: string | null }>({});
  const [confirming, setConfirming] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [result, setResult] = useState<WalletTransaction | null>(null);
  const value = parseAmount(amount) ?? 0;
  const selected: BankAccount | undefined = banks.data?.find((bank) => bank.id === accountId);

  // Pre-select the first saved account once the list arrives.
  useEffect(() => {
    if (!accountId && banks.data?.length) setAccountId(banks.data[0].id);
  }, [accountId, banks.data]);

  const save = useMutation({
    mutationFn: addBankAccount,
    onSuccess: (account) => {
      setAccountId(account.id);
      setAdding(false);
      setNewAccount(EMPTY_ACCOUNT);
      void invalidateWallet(queryClient);
    },
  });
  const withdraw = useMutation({
    mutationFn: withdrawToBank,
    onSuccess: (tx) => {
      setConfirming(false);
      setResult(tx);
      void invalidateWallet(queryClient);
    },
  });

  const updateAccount = (key: keyof NewAccount, text: string) => {
    const cleaned = key === 'ifsc' ? text.toUpperCase().replace(/[^A-Z0-9]/g, '') : key === 'holderName' ? text : text.replace(/\D/g, '');
    setNewAccount((current) => ({ ...current, [key]: cleaned }));
    setAccountErrors((current) => ({ ...current, [key]: undefined }));
  };

  const saveAccount = () => {
    const found = validateNewAccount(newAccount);
    setAccountErrors(found);
    if (Object.keys(found).length) return;
    save.mutate({ holderName: newAccount.holderName, accountNumber: newAccount.accountNumber, ifsc: newAccount.ifsc });
  };

  const review = () => {
    const next = {
      account: selected ? null : 'Choose or add a bank account',
      amount: validateAmount(amount, { min: WALLET_LIMITS.withdrawMin, max: WALLET_LIMITS.withdrawMax, balance }),
    };
    setErrors(next);
    if (next.account || next.amount) return;
    withdraw.reset();
    setConfirming(true);
  };

  if (result) {
    return (
      <FlowScreen title="Withdraw to Bank" onBack={goBack}>
        <TransactionResult
          tx={result}
          successTitle="Transfer started"
          successMessage={`${formatRupees(result.amount)} is on its way to ${result.detail}.`}
          rows={[{ label: 'To account', value: result.detail }]}
          onDone={goBack}
          againLabel="Make another withdrawal"
          onAgain={() => {
            setResult(null);
            setAmount('');
            setSimulateFailure(false);
          }}
        />
      </FlowScreen>
    );
  }

  return (
    <FlowScreen title="Withdraw to Bank" subtitle="Move wallet money to your bank account" onBack={goBack}>
      <Card>
        <SectionTitle>To bank account</SectionTitle>
        {banks.isPending ? (
          <ActivityIndicator color={palette.blue} style={{ marginVertical: 12 }} />
        ) : banks.isError ? (
          banks.error instanceof ServiceNotLiveError ? (
            <Text style={{ color: palette.muted, fontSize: 12, marginBottom: 12 }}>Bank accounts can be added once the wallet is live.</Text>
          ) : (
            <Notice tone="failed" title="Could not load your bank accounts" message={errorMessage(banks.error)} />
          )
        ) : (
          banks.data.map((bank) => {
            const isSelected = bank.id === accountId;
            return (
              <PressableScale
                key={bank.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={`${bank.bankName} account ending ${bank.accountLast4}`}
                onPress={() => {
                  setAccountId(bank.id);
                  setErrors((current) => ({ ...current, account: null }));
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 16,
                  borderWidth: 1.5,
                  borderColor: isSelected ? palette.blue : palette.line,
                  backgroundColor: isSelected ? '#F2F6FF' : '#fff',
                  marginBottom: 10,
                }}
              >
                <Landmark size={20} color={isSelected ? palette.blue : palette.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700' }}>
                    {bank.bankName} •••• {bank.accountLast4}
                  </Text>
                  <Text style={{ fontSize: 11, color: palette.muted, marginTop: 2 }}>
                    {bank.holderName} · {bank.ifsc}
                  </Text>
                </View>
                {isSelected ? <CircleCheck size={20} color={palette.blue} /> : <Circle size={20} color="#B6C4D1" />}
              </PressableScale>
            );
          })
        )}
        {errors.account ? <Text style={{ color: '#C2372F', fontSize: 11, marginBottom: 10 }}>{errors.account}</Text> : null}

        {adding ? (
          <View style={{ borderTopWidth: 1, borderTopColor: palette.line, paddingTop: 14, marginTop: 4 }}>
            <SectionTitle>Add a bank account</SectionTitle>
            <Field label="Account holder name" value={newAccount.holderName} onChangeText={(text) => updateAccount('holderName', text)} error={accountErrors.holderName} placeholder="As per bank records" autoCapitalize="words" maxLength={60} />
            <Field label="Account number" value={newAccount.accountNumber} onChangeText={(text) => updateAccount('accountNumber', text)} error={accountErrors.accountNumber} placeholder="9 to 18 digits" keyboardType="number-pad" maxLength={18} />
            <Field label="Confirm account number" value={newAccount.confirmNumber} onChangeText={(text) => updateAccount('confirmNumber', text)} error={accountErrors.confirmNumber} placeholder="Type it again" keyboardType="number-pad" maxLength={18} />
            <Field label="IFSC" value={newAccount.ifsc} onChangeText={(text) => updateAccount('ifsc', text)} error={accountErrors.ifsc} placeholder="e.g. SBIN0001234" hint="Printed on your cheque book or passbook" autoCapitalize="characters" maxLength={11} />
            {save.isError ? <Notice tone="failed" title="Account not saved" message={errorMessage(save.error)} /> : null}
            <View style={{ gap: 10 }}>
              <ActionButton label="Save account" loading={save.isPending} onPress={saveAccount} />
              <QuietButton
                label="Cancel"
                disabled={save.isPending}
                onPress={() => {
                  setAdding(false);
                  setNewAccount(EMPTY_ACCOUNT);
                  setAccountErrors({});
                  save.reset();
                }}
              />
            </View>
          </View>
        ) : (
          <PressableScale
            onPress={() => setAdding(true)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
          >
            <Plus size={18} color={palette.blue} />
            <Text style={{ color: palette.blue, fontWeight: '700', fontSize: 13 }}>Add bank account</Text>
          </PressableScale>
        )}
      </Card>

      <Card>
        <Text style={{ color: palette.muted, fontSize: 12, marginBottom: 14 }}>
          Available balance:{' '}
          <Text style={{ fontSize: 12, fontWeight: '800' }}>
            {balance !== undefined ? formatRupees(balance) : summary.isError ? 'unavailable' : '…'}
          </Text>
        </Text>
        <AmountField
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            setErrors((current) => ({ ...current, amount: null }));
          }}
          error={errors.amount}
          hint={`Between ${formatRupees(WALLET_LIMITS.withdrawMin, 0)} and ${formatRupees(WALLET_LIMITS.withdrawMax, 0)}`}
          quickAmounts={[1000, 2000, 5000]}
        />
        <ActionButton label="Continue" onPress={review} />
      </Card>

      <ConfirmSheet
        visible={confirming}
        title="Confirm bank transfer"
        rows={[
          { label: 'Withdraw', value: formatRupees(value), strong: true },
          { label: 'To', value: selected ? `${selected.bankName} •••• ${selected.accountLast4}` : '' },
          { label: 'Account holder', value: selected?.holderName ?? '' },
          { label: 'IFSC', value: selected?.ifsc ?? '' },
          ...(balance !== undefined ? [{ label: 'Balance after', value: formatRupees(Math.max(0, balance - value)) }] : []),
        ]}
        note="Bank transfers usually arrive within a few minutes, and can take up to one working day."
        confirmLabel={`Withdraw ${formatRupees(value)}`}
        loading={withdraw.isPending}
        error={withdraw.isError ? errorMessage(withdraw.error) : null}
        simulateFailure={simulateFailure}
        onToggleSimulateFailure={() => setSimulateFailure((current) => !current)}
        onConfirm={() => selected && withdraw.mutate({ amount: value, accountId: selected.id, simulateFailure })}
        onCancel={() => setConfirming(false)}
      />
    </FlowScreen>
  );
}
