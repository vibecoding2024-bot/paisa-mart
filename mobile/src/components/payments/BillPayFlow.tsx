import { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Circle } from 'lucide-react-native';
import { ActionButton, Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import {
  AmountField,
  Card,
  ChipGroup,
  ConfirmSheet,
  Field,
  FlowScreen,
  InfoRows,
  Notice,
  PickerField,
  ResultPanel,
  SectionTitle,
} from '@/components/payments/ui';
import { errorMessage, formatDateTime, formatRupees, parseAmount, validateAmount } from '@/lib/payments-core';
import {
  BILL_METHOD_LABELS,
  fetchBill,
  normalizeFieldValue,
  payBill,
  validateBbpsField,
  type BbpsCategory,
  type BillPaymentMethod,
  type BillReceipt,
  type FetchedBill,
} from '@/lib/bbps-service';
import { invalidateWallet, useWalletSummary } from '@/lib/wallet-service';

const OTHER = 'other';

/**
 * The bill payment journey for one BBPS category:
 * 1. choose the biller and enter the consumer/account number, 2. fetch the bill (or plans),
 * 3. choose the amount and how to pay, 4. confirm, 5. receipt (success or failure).
 */
export function BillPayFlow({
  category,
  title,
  defaultMethod = 'upi',
  onExit,
  onDone,
}: {
  category: BbpsCategory;
  title?: string;
  defaultMethod?: BillPaymentMethod;
  onExit: () => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const summary = useWalletSummary();
  const balance = summary.data?.balance;
  const [biller, setBiller] = useState('');
  const [billerError, setBillerError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>({});
  const [bill, setBill] = useState<FetchedBill | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [method, setMethod] = useState<BillPaymentMethod>(defaultMethod);
  const [confirming, setConfirming] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [receipt, setReceipt] = useState<BillReceipt | null>(null);

  const fetcher = useMutation({
    mutationFn: fetchBill,
    onSuccess: (fetched) => {
      setBill(fetched);
      setChoice(category.amountMode === 'credit-card' ? 'total' : null);
      setCustomAmount('');
      setAmountError(null);
    },
  });
  const payer = useMutation({
    mutationFn: payBill,
    onSuccess: (paid) => {
      setConfirming(false);
      setReceipt(paid);
      void invalidateWallet(queryClient);
    },
  });

  const screenTitle = title ?? category.label;
  const usesCustomAmount =
    category.amountMode === 'custom' || ((category.amountMode === 'credit-card' || category.amountMode === 'plans') && choice === OTHER);

  const amountToPay: number | null = (() => {
    if (!bill) return null;
    if (category.amountMode === 'fixed') return bill.amountDue;
    if (usesCustomAmount) return parseAmount(customAmount);
    if (category.amountMode === 'credit-card') return choice === 'minimum' ? bill.minimumDue ?? null : bill.amountDue;
    return bill.plans?.find((plan) => plan.id === choice)?.amount ?? null;
  })();

  const fetchDetails = () => {
    const nextErrors: Record<string, string | null> = {};
    for (const field of category.fields) nextErrors[field.key] = validateBbpsField(field, values[field.key] ?? '');
    const missingBiller = biller ? null : `Choose the ${category.billerLabel.toLowerCase()}`;
    setFieldErrors(nextErrors);
    setBillerError(missingBiller);
    if (missingBiller || Object.values(nextErrors).some(Boolean)) return;
    const normalized: Record<string, string> = {};
    for (const field of category.fields) normalized[field.key] = normalizeFieldValue(field, values[field.key] ?? '');
    fetcher.mutate({ categoryId: category.id, biller, values: normalized });
  };

  const review = () => {
    if (!bill) return;
    let error: string | null = null;
    if (category.amountMode === 'plans' && !choice) error = 'Choose a plan or enter another amount';
    else if (usesCustomAmount) {
      const max = category.amountMode === 'credit-card' && bill.amountDue ? bill.amountDue : category.amountRange.max;
      error = validateAmount(customAmount, { min: category.amountRange.min, max });
    }
    if (!error && amountToPay !== null && method === 'wallet' && balance !== undefined && amountToPay > balance) {
      error = `Not enough wallet balance (available ${formatRupees(balance)}). Choose UPI or add money first.`;
    }
    setAmountError(error);
    if (error || amountToPay === null) return;
    payer.reset();
    setConfirming(true);
  };

  const resetAll = () => {
    setReceipt(null);
    setBill(null);
    setValues({});
    setBiller('');
    setSimulateFailure(false);
    fetcher.reset();
    payer.reset();
  };

  // ── Step 3: receipt ──
  if (receipt) {
    const ok = receipt.status === 'success';
    return (
      <FlowScreen title={screenTitle} onBack={onDone}>
        <ResultPanel
          status={receipt.status}
          title={ok ? 'Payment successful' : 'Payment failed'}
          message={ok ? `${formatRupees(receipt.amount)} paid to ${receipt.biller}.` : receipt.failureReason ?? 'The payment did not go through. No money was taken.'}
          rows={[
            { label: 'Amount', value: formatRupees(receipt.amount), strong: true },
            { label: 'Biller', value: receipt.biller },
            { label: 'Customer', value: receipt.customerName },
            { label: 'Number', value: receipt.accountLabel },
            { label: 'Paid from', value: BILL_METHOD_LABELS[receipt.method] },
            { label: 'BBPS reference', value: receipt.bbpsReference },
            { label: 'Transaction ID', value: receipt.transactionId },
            { label: 'Date & time', value: formatDateTime(receipt.paidAt) },
          ]}
          primaryLabel="Done"
          onPrimary={onDone}
          secondaryLabel={ok ? 'Pay another bill' : 'Try again'}
          onSecondary={
            ok
              ? resetAll
              : () => {
                  setReceipt(null);
                  setSimulateFailure(false);
                }
          }
        />
      </FlowScreen>
    );
  }

  // ── Step 2: bill, amount and payment method ──
  if (bill) {
    return (
      <FlowScreen title={screenTitle} subtitle="Step 2 of 2 · Review and pay" onBack={() => setBill(null)} backLabel="Change details">
        <Card>
          <Text style={{ color: palette.muted, fontSize: 11 }}>{category.label}</Text>
          <Text style={{ fontSize: 16, fontWeight: '800', marginTop: 2 }}>{biller}</Text>
          <Text style={{ color: palette.muted, fontSize: 12, marginTop: 2, marginBottom: 8 }}>
            {bill.customerName} · {bill.accountLabel}
          </Text>
          <InfoRows rows={bill.lines} />
          {bill.amountDue !== null ? (
            <View style={{ marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '700' }}>{category.amountMode === 'credit-card' ? 'Total due' : 'Amount due'}</Text>
              <Text style={{ fontSize: 22, fontWeight: '800', letterSpacing: -0.6 }}>{formatRupees(bill.amountDue)}</Text>
            </View>
          ) : null}
        </Card>

        {category.amountMode === 'credit-card' ? (
          <Card>
            <SectionTitle>How much to pay?</SectionTitle>
            <ChipGroup
              options={[
                { id: 'total', label: `Total ${formatRupees(bill.amountDue ?? 0, 0)}` },
                { id: 'minimum', label: `Minimum ${formatRupees(bill.minimumDue ?? 0, 0)}` },
                { id: OTHER, label: 'Other amount' },
              ]}
              value={choice}
              onChange={(next) => {
                setChoice(next);
                setAmountError(null);
              }}
            />
            {choice === OTHER ? (
              <AmountField value={customAmount} onChangeText={(text) => { setCustomAmount(text); setAmountError(null); }} error={amountError} hint={`Between ${formatRupees(category.amountRange.min, 0)} and the total due`} />
            ) : amountError ? (
              <Text style={{ color: '#C2372F', fontSize: 11 }}>{amountError}</Text>
            ) : null}
          </Card>
        ) : null}

        {category.amountMode === 'plans' ? (
          <Card>
            <SectionTitle>Choose a plan</SectionTitle>
            {bill.plans?.map((plan) => {
              const isSelected = choice === plan.id;
              return (
                <PressableScale
                  key={plan.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  accessibilityLabel={`Plan ${formatRupees(plan.amount, 0)}, ${plan.validity}`}
                  onPress={() => {
                    setChoice(plan.id);
                    setAmountError(null);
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
                  <View style={{ width: 70 }}>
                    <Text style={{ fontSize: 17, fontWeight: '800' }}>{formatRupees(plan.amount, 0)}</Text>
                    <Text style={{ fontSize: 11, color: palette.muted }}>{plan.validity}</Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 12, color: palette.ink, lineHeight: 18 }}>{plan.benefits}</Text>
                  {isSelected ? <CircleCheck size={20} color={palette.blue} /> : <Circle size={20} color="#B6C4D1" />}
                </PressableScale>
              );
            })}
            <Text style={{ color: palette.muted, fontSize: 11, marginBottom: 10 }}>Sample plans for the demo. Real plans and prices come from the operator.</Text>
            <ChipGroup options={[{ id: OTHER, label: 'Enter another amount' }]} value={choice === OTHER ? OTHER : null} onChange={() => { setChoice(OTHER); setAmountError(null); }} />
            {choice === OTHER ? (
              <AmountField value={customAmount} onChangeText={(text) => { setCustomAmount(text); setAmountError(null); }} error={amountError} hint={`Between ${formatRupees(category.amountRange.min, 0)} and ${formatRupees(category.amountRange.max, 0)}`} />
            ) : amountError ? (
              <Text style={{ color: '#C2372F', fontSize: 11 }}>{amountError}</Text>
            ) : null}
          </Card>
        ) : null}

        {category.amountMode === 'custom' ? (
          <Card>
            <SectionTitle>Recharge amount</SectionTitle>
            <AmountField
              value={customAmount}
              onChangeText={(text) => {
                setCustomAmount(text);
                setAmountError(null);
              }}
              error={amountError}
              hint={`Between ${formatRupees(category.amountRange.min, 0)} and ${formatRupees(category.amountRange.max, 0)}`}
              quickAmounts={bill.suggestedAmounts}
            />
          </Card>
        ) : null}

        <Card>
          <SectionTitle>Pay from</SectionTitle>
          <ChipGroup
            options={[
              { id: 'wallet' as const, label: balance !== undefined ? `Wallet (${formatRupees(balance)})` : 'Wallet balance' },
              { id: 'upi' as const, label: 'UPI' },
            ]}
            value={method}
            onChange={(next) => {
              setMethod(next);
              setAmountError(null);
            }}
          />
          {category.amountMode === 'fixed' && amountError ? <Text style={{ color: '#C2372F', fontSize: 11, marginBottom: 10 }}>{amountError}</Text> : null}
          <ActionButton label={amountToPay ? `Pay ${formatRupees(amountToPay)}` : 'Pay'} onPress={review} />
        </Card>

        <ConfirmSheet
          visible={confirming}
          title="Confirm payment"
          rows={[
            { label: 'Pay', value: formatRupees(amountToPay ?? 0), strong: true },
            { label: 'Biller', value: biller },
            { label: 'Customer', value: bill.customerName },
            { label: 'Number', value: bill.accountLabel },
            { label: 'Pay from', value: BILL_METHOD_LABELS[method] },
          ]}
          note="Bill payments cannot be cancelled once confirmed. Check the details before you pay."
          confirmLabel={`Pay ${formatRupees(amountToPay ?? 0)}`}
          loading={payer.isPending}
          error={payer.isError ? errorMessage(payer.error) : null}
          simulateFailure={simulateFailure}
          onToggleSimulateFailure={() => setSimulateFailure((current) => !current)}
          onConfirm={() => {
            if (amountToPay === null) return;
            const normalized: Record<string, string> = {};
            for (const field of category.fields) normalized[field.key] = normalizeFieldValue(field, values[field.key] ?? '');
            payer.mutate({ categoryId: category.id, biller, values: normalized, bill, amount: amountToPay, method, simulateFailure });
          }}
          onCancel={() => setConfirming(false)}
        />
      </FlowScreen>
    );
  }

  // ── Step 1: biller and number ──
  return (
    <FlowScreen title={screenTitle} subtitle="Step 1 of 2 · Enter your details" onBack={onExit}>
      <Card>
        <PickerField
          label={category.billerLabel}
          value={biller}
          options={category.billers}
          onSelect={(next) => {
            setBiller(next);
            setBillerError(null);
            fetcher.reset();
          }}
          error={billerError}
        />
        {category.fields.map((field) => (
          <Field
            key={field.key}
            label={field.label}
            value={values[field.key] ?? ''}
            onChangeText={(text) => {
              const cleaned = field.keyboard === 'default' ? (field.normalize ? text.toUpperCase() : text) : text.replace(/\D/g, '');
              setValues((current) => ({ ...current, [field.key]: cleaned }));
              setFieldErrors((current) => ({ ...current, [field.key]: null }));
              fetcher.reset();
            }}
            error={fieldErrors[field.key]}
            hint={field.hint}
            placeholder={field.placeholder}
            keyboardType={field.keyboard}
            maxLength={field.maxLength}
            autoCapitalize={field.normalize ? 'characters' : 'none'}
          />
        ))}
        {fetcher.isError ? <Notice tone="failed" title="Could not fetch the details" message={errorMessage(fetcher.error)} /> : null}
        <ActionButton label={category.fetchLabel} loading={fetcher.isPending} onPress={fetchDetails} />
      </Card>
    </FlowScreen>
  );
}
