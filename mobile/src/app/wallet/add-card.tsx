import { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ActionButton } from '@/components/brand';
import { AmountField, Card, ConfirmSheet, FlowScreen, InfoRows, Notice, useGoBack } from '@/components/payments/ui';
import { TransactionResult } from '@/components/payments/transactions';
import { errorMessage, formatRupees, parseAmount, validateAmount } from '@/lib/payments-core';
import {
  DEMO_CARD_FEE_PERCENT,
  WALLET_LIMITS,
  addMoneyByCreditCard,
  cardFeeFor,
  invalidateWallet,
  type WalletTransaction,
} from '@/lib/wallet-service';

export default function AddMoneyCardScreen() {
  const goBack = useGoBack('/wallet');
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [result, setResult] = useState<WalletTransaction | null>(null);
  const mutation = useMutation({
    mutationFn: addMoneyByCreditCard,
    onSuccess: (tx) => {
      setConfirming(false);
      setResult(tx);
      void invalidateWallet(queryClient);
    },
  });
  const value = parseAmount(amount) ?? 0;
  const fee = cardFeeFor(value);
  const feeLabel = `Card fee (${DEMO_CARD_FEE_PERCENT}%, sample)`;

  const review = () => {
    const error = validateAmount(amount, { min: WALLET_LIMITS.addMin, max: WALLET_LIMITS.addMax });
    setAmountError(error);
    if (error) return;
    mutation.reset();
    setConfirming(true);
  };

  if (result) {
    return (
      <FlowScreen title="Add Money via Credit Card" onBack={goBack}>
        <TransactionResult
          tx={result}
          successTitle="Money added"
          successMessage={`${formatRupees(result.amount)} was added to your wallet.`}
          rows={[
            { label: 'Paid using', value: 'Credit card' },
            { label: feeLabel, value: formatRupees(result.fee) },
          ]}
          onDone={goBack}
          againLabel="Add more money"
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
    <FlowScreen title="Add Money via Credit Card" subtitle="Top up your wallet with a credit card" onBack={goBack}>
      <Card>
        <AmountField
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            setAmountError(null);
          }}
          error={amountError}
          hint={`Between ${formatRupees(WALLET_LIMITS.addMin, 0)} and ${formatRupees(WALLET_LIMITS.addMax, 0)}`}
          quickAmounts={[1000, 2000, 5000, 10000]}
        />
        {value > 0 ? (
          <View style={{ marginBottom: 14 }}>
            <InfoRows
              rows={[
                { label: 'Added to wallet', value: formatRupees(value) },
                { label: feeLabel, value: formatRupees(fee) },
                { label: 'Charged to your card', value: formatRupees(value + fee), strong: true },
              ]}
            />
          </View>
        ) : null}
        <ActionButton label="Continue" onPress={review} />
      </Card>
      <Notice
        tone="info"
        title="Your card details stay with your bank"
        message="You enter the card number, expiry and CVV on the card network's secure payment page. Paisa Mart never sees or stores them."
      />
      <ConfirmSheet
        visible={confirming}
        title="Confirm card top-up"
        rows={[
          { label: 'Add to wallet', value: formatRupees(value) },
          { label: feeLabel, value: formatRupees(fee) },
          { label: 'Total charged to card', value: formatRupees(value + fee), strong: true },
        ]}
        note="Next you will be taken to the secure card payment page to approve this payment."
        confirmLabel={`Pay ${formatRupees(value + fee)}`}
        loading={mutation.isPending}
        error={mutation.isError ? errorMessage(mutation.error) : null}
        simulateFailure={simulateFailure}
        onToggleSimulateFailure={() => setSimulateFailure((current) => !current)}
        onConfirm={() => mutation.mutate({ amount: value, simulateFailure })}
        onCancel={() => setConfirming(false)}
      />
    </FlowScreen>
  );
}
