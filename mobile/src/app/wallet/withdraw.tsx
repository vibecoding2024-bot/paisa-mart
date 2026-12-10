import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ActionButton, Typography as Text, palette } from '@/components/brand';
import { AmountField, Card, ConfirmSheet, Field, FlowScreen, useGoBack } from '@/components/payments/ui';
import { TransactionResult } from '@/components/payments/transactions';
import { errorMessage, formatRupees, isValidUpiId, parseAmount, validateAmount } from '@/lib/payments-core';
import { WALLET_LIMITS, invalidateWallet, useWalletSummary, withdrawToUpi, type WalletTransaction } from '@/lib/wallet-service';

export default function WithdrawScreen() {
  const goBack = useGoBack('/wallet');
  const queryClient = useQueryClient();
  const summary = useWalletSummary();
  const balance = summary.data?.balance;
  const [amount, setAmount] = useState('');
  const [upiId, setUpiId] = useState('');
  const [errors, setErrors] = useState<{ amount?: string | null; upi?: string | null }>({});
  const [confirming, setConfirming] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [result, setResult] = useState<WalletTransaction | null>(null);
  const mutation = useMutation({
    mutationFn: withdrawToUpi,
    onSuccess: (tx) => {
      setConfirming(false);
      setResult(tx);
      void invalidateWallet(queryClient);
    },
  });
  const value = parseAmount(amount) ?? 0;

  const review = () => {
    const next = {
      amount: validateAmount(amount, { min: WALLET_LIMITS.withdrawMin, max: WALLET_LIMITS.withdrawMax, balance }),
      upi: !upiId.trim() ? 'Enter a UPI ID' : isValidUpiId(upiId) ? null : 'Enter a valid UPI ID, like name@bank',
    };
    setErrors(next);
    if (next.amount || next.upi) return;
    mutation.reset();
    setConfirming(true);
  };

  if (result) {
    return (
      <FlowScreen title="Withdraw" onBack={goBack}>
        <TransactionResult
          tx={result}
          successTitle="Withdrawal sent"
          successMessage={`${formatRupees(result.amount)} was sent to ${result.detail}.`}
          rows={[{ label: 'To UPI ID', value: result.detail }]}
          onDone={goBack}
          againLabel="Withdraw again"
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
    <FlowScreen title="Withdraw" subtitle="Send wallet money to any UPI ID" onBack={goBack}>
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
          quickAmounts={[500, 1000, 2000]}
        />
        <Field
          label="UPI ID"
          value={upiId}
          onChangeText={(text) => {
            setUpiId(text.trim());
            setErrors((current) => ({ ...current, upi: null }));
          }}
          error={errors.upi}
          placeholder="name@bank"
          hint="The money reaches the bank account linked to this UPI ID"
          maxLength={80}
        />
        <ActionButton label="Continue" onPress={review} />
      </Card>
      <ConfirmSheet
        visible={confirming}
        title="Confirm withdrawal"
        rows={[
          { label: 'Withdraw', value: formatRupees(value), strong: true },
          { label: 'To UPI ID', value: upiId },
          ...(balance !== undefined ? [{ label: 'Balance after', value: formatRupees(Math.max(0, balance - value)) }] : []),
        ]}
        note="Check the UPI ID carefully. Money sent to a wrong UPI ID may not be recoverable."
        confirmLabel={`Withdraw ${formatRupees(value)}`}
        loading={mutation.isPending}
        error={mutation.isError ? errorMessage(mutation.error) : null}
        simulateFailure={simulateFailure}
        onToggleSimulateFailure={() => setSimulateFailure((current) => !current)}
        onConfirm={() => mutation.mutate({ amount: value, upiId, simulateFailure })}
        onCancel={() => setConfirming(false)}
      />
    </FlowScreen>
  );
}
