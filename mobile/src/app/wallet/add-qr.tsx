import { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ActionButton, Typography as Text, palette } from '@/components/brand';
import { AmountField, Card, ConfirmSheet, FlowScreen, Notice, QuietButton, useGoBack } from '@/components/payments/ui';
import { TransactionResult } from '@/components/payments/transactions';
import { DemoQr } from '@/components/payments/DemoQr';
import { IS_PAYMENTS_DEMO, errorMessage, formatRupees, formatTime, parseAmount, validateAmount } from '@/lib/payments-core';
import { WALLET_LIMITS, checkQrTopUp, createQrTopUp, invalidateWallet, type QrTopUp, type WalletTransaction } from '@/lib/wallet-service';

export default function AddMoneyQrScreen() {
  const goBack = useGoBack('/wallet');
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [request, setRequest] = useState<QrTopUp | null>(null);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [result, setResult] = useState<WalletTransaction | null>(null);
  const value = parseAmount(amount) ?? 0;

  const create = useMutation({
    mutationFn: createQrTopUp,
    onSuccess: (created) => {
      setConfirming(false);
      setRequest(created);
    },
  });
  const check = useMutation({
    mutationFn: checkQrTopUp,
    onSuccess: (tx) => {
      setRequest(null);
      setResult(tx);
      void invalidateWallet(queryClient);
    },
  });

  const review = () => {
    const error = validateAmount(amount, { min: WALLET_LIMITS.addMin, max: WALLET_LIMITS.addMax });
    setAmountError(error);
    if (error) return;
    create.reset();
    setConfirming(true);
  };

  const startAgain = () => {
    setResult(null);
    setRequest(null);
    setAmount('');
    setSimulateFailure(false);
    check.reset();
  };

  if (result) {
    return (
      <FlowScreen title="Add Money via QR" onBack={goBack}>
        <TransactionResult
          tx={result}
          successTitle="Payment received"
          successMessage={`${formatRupees(result.amount)} was added to your wallet.`}
          rows={[{ label: 'Paid using', value: 'UPI QR' }]}
          onDone={goBack}
          againLabel="Create another QR"
          onAgain={startAgain}
        />
      </FlowScreen>
    );
  }

  if (request) {
    return (
      <FlowScreen title="Add Money via QR" subtitle="Scan and pay to top up" onBack={startAgain} backLabel="Cancel this QR">
        <Card style={{ alignItems: 'center' }}>
          <Text style={{ color: palette.muted, fontSize: 12 }}>Amount to pay</Text>
          <Text style={{ fontSize: 28, fontWeight: '800', letterSpacing: -0.8, marginTop: 2, marginBottom: 14 }}>{formatRupees(request.amount)}</Text>
          <DemoQr seedText={request.qrText} />
          <Text style={{ color: palette.muted, fontSize: 12, textAlign: 'center', marginTop: 14, lineHeight: 18 }}>
            Open any UPI app on another phone, scan this code and pay {formatRupees(request.amount)}. Valid until {formatTime(request.expiresAt)}.
          </Text>
        </Card>
        {IS_PAYMENTS_DEMO ? (
          <Notice tone="info" message="Demo: this QR is sample artwork. Tap “I have paid” to simulate the payment arriving." />
        ) : null}
        {check.isError ? <Notice tone="failed" title="Could not check the payment" message={errorMessage(check.error)} /> : null}
        <View style={{ gap: 10 }}>
          <ActionButton label="I have paid, check status" loading={check.isPending} onPress={() => check.mutate({ requestId: request.requestId, simulateFailure })} />
          <QuietButton label="Cancel" disabled={check.isPending} onPress={startAgain} />
        </View>
      </FlowScreen>
    );
  }

  return (
    <FlowScreen title="Add Money via QR" subtitle="Create a QR code and pay it from any UPI app" onBack={goBack}>
      <Card>
        <AmountField
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            setAmountError(null);
          }}
          error={amountError}
          hint={`Between ${formatRupees(WALLET_LIMITS.addMin, 0)} and ${formatRupees(WALLET_LIMITS.addMax, 0)}`}
          quickAmounts={[500, 1000, 2000]}
        />
        <ActionButton label="Generate QR" onPress={review} />
      </Card>
      <ConfirmSheet
        visible={confirming}
        title="Create payment QR"
        rows={[
          { label: 'Add to wallet', value: formatRupees(value), strong: true },
          { label: 'QR valid for', value: '10 minutes' },
        ]}
        note="The QR code works for this amount only."
        confirmLabel="Generate QR"
        loading={create.isPending}
        error={create.isError ? errorMessage(create.error) : null}
        simulateFailure={simulateFailure}
        onToggleSimulateFailure={() => setSimulateFailure((current) => !current)}
        onConfirm={() => create.mutate({ amount: value })}
        onCancel={() => setConfirming(false)}
      />
    </FlowScreen>
  );
}
