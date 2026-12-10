import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ActionButton } from '@/components/brand';
import { AmountField, Card, ChipGroup, ConfirmSheet, FlowScreen, SectionTitle, useGoBack } from '@/components/payments/ui';
import { TransactionResult } from '@/components/payments/transactions';
import { errorMessage, formatRupees, parseAmount, validateAmount } from '@/lib/payments-core';
import {
  ADD_MONEY_METHOD_LABELS,
  WALLET_LIMITS,
  addMoney,
  invalidateWallet,
  type AddMoneyMethod,
  type WalletTransaction,
} from '@/lib/wallet-service';

const METHODS = (Object.keys(ADD_MONEY_METHOD_LABELS) as AddMoneyMethod[]).map((id) => ({ id, label: ADD_MONEY_METHOD_LABELS[id] }));

export default function AddMoneyScreen() {
  const goBack = useGoBack('/wallet');
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<AddMoneyMethod>('upi');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [result, setResult] = useState<WalletTransaction | null>(null);
  const mutation = useMutation({
    mutationFn: addMoney,
    onSuccess: (tx) => {
      setConfirming(false);
      setResult(tx);
      void invalidateWallet(queryClient);
    },
  });
  const value = parseAmount(amount) ?? 0;

  const review = () => {
    const error = validateAmount(amount, { min: WALLET_LIMITS.addMin, max: WALLET_LIMITS.addMax });
    setAmountError(error);
    if (error) return;
    mutation.reset();
    setConfirming(true);
  };

  const startAgain = () => {
    setResult(null);
    setAmount('');
    setSimulateFailure(false);
  };

  if (result) {
    return (
      <FlowScreen title="Add Money" onBack={goBack}>
        <TransactionResult
          tx={result}
          successTitle="Money added"
          successMessage={`${formatRupees(result.amount)} was added to your wallet.`}
          rows={[{ label: 'Paid using', value: ADD_MONEY_METHOD_LABELS[method] }]}
          onDone={goBack}
          againLabel="Add more money"
          onAgain={startAgain}
        />
      </FlowScreen>
    );
  }

  return (
    <FlowScreen title="Add Money" subtitle="Top up your wallet balance" onBack={goBack}>
      <Card>
        <AmountField
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            setAmountError(null);
          }}
          error={amountError}
          hint={`Between ${formatRupees(WALLET_LIMITS.addMin, 0)} and ${formatRupees(WALLET_LIMITS.addMax, 0)}`}
          quickAmounts={[500, 1000, 2000, 5000]}
        />
        <SectionTitle>Pay using</SectionTitle>
        <ChipGroup options={METHODS} value={method} onChange={setMethod} />
        <ActionButton label="Continue" onPress={review} />
      </Card>
      <ConfirmSheet
        visible={confirming}
        title="Confirm top-up"
        rows={[
          { label: 'Add to wallet', value: formatRupees(value), strong: true },
          { label: 'Pay using', value: ADD_MONEY_METHOD_LABELS[method] },
        ]}
        note="You will approve the payment in your UPI app or on your bank's page."
        confirmLabel={`Add ${formatRupees(value)}`}
        loading={mutation.isPending}
        error={mutation.isError ? errorMessage(mutation.error) : null}
        simulateFailure={simulateFailure}
        onToggleSimulateFailure={() => setSimulateFailure((current) => !current)}
        onConfirm={() => mutation.mutate({ amount: value, method, simulateFailure })}
        onCancel={() => setConfirming(false)}
      />
    </FlowScreen>
  );
}
