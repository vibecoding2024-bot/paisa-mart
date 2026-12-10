import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react-native';
import { ActionButton, Typography as Text, palette } from '@/components/brand';
import { Card, ChipGroup, ConfirmSheet, Field, FlowScreen, Notice, SectionTitle, useGoBack } from '@/components/payments/ui';
import { TransactionDetailSheet, TransactionList } from '@/components/payments/transactions';
import {
  endOfDay,
  errorMessage,
  formatDate,
  formatDayInput,
  formatRupees,
  parseDayInput,
  roundMoney,
  startOfDay,
} from '@/lib/payments-core';
import { buildStatementCsv, listWalletTransactions, useWalletTransactions, type WalletTransaction } from '@/lib/wallet-service';
import { saveStatementFile } from '@/lib/statement-export';

type Preset = '7' | '30' | '90' | 'custom';
const PRESETS: { id: Preset; label: string }[] = [
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
  { id: 'custom', label: 'Custom' },
];
const DAY = 86_400_000;
const MAX_RANGE_DAYS = 366;

interface Range {
  from: Date;
  to: Date;
}

const presetRange = (days: number): Range => {
  const to = startOfDay(new Date());
  return { from: new Date(to.getTime() - (days - 1) * DAY), to };
};

function validateRange(fromText: string, toText: string): { range?: Range; fromError?: string; toError?: string } {
  const from = parseDayInput(fromText);
  const to = parseDayInput(toText);
  const today = endOfDay(new Date());
  if (!from) return { fromError: 'Use the format DD-MM-YYYY' };
  if (!to) return { toError: 'Use the format DD-MM-YYYY' };
  if (from > today) return { fromError: 'The start date cannot be in the future' };
  if (to > today) return { toError: 'The end date cannot be in the future' };
  if (from > to) return { toError: 'The end date must be on or after the start date' };
  if ((to.getTime() - from.getTime()) / DAY > MAX_RANGE_DAYS) return { toError: 'Choose a range of up to one year' };
  return { range: { from, to } };
}

export default function StatementScreen() {
  const goBack = useGoBack('/wallet');
  const [preset, setPreset] = useState<Preset>('30');
  const [range, setRange] = useState<Range>(() => presetRange(30));
  const [fromText, setFromText] = useState(() => formatDayInput(presetRange(30).from));
  const [toText, setToText] = useState(() => formatDayInput(new Date()));
  const [rangeErrors, setRangeErrors] = useState<{ fromError?: string; toError?: string }>({});
  const [selected, setSelected] = useState<WalletTransaction | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [downloadState, setDownloadState] = useState<'idle' | 'done' | 'failed'>('idle');

  const transactions = useWalletTransactions({ from: range.from, to: range.to });
  const totals = useMemo(() => {
    const done = (transactions.data ?? []).filter((tx) => tx.status === 'success');
    return {
      moneyIn: roundMoney(done.filter((tx) => tx.direction === 'credit').reduce((sum, tx) => sum + tx.amount, 0)),
      moneyOut: roundMoney(done.filter((tx) => tx.direction === 'debit').reduce((sum, tx) => sum + tx.amount, 0)),
    };
  }, [transactions.data]);
  const fileName = `paisa-mart-wallet-statement_${formatDayInput(range.from)}_to_${formatDayInput(range.to)}.csv`;

  const download = useMutation({
    mutationFn: async () => {
      // Fetch fresh for the file, so it matches the selected range even if the list is still loading.
      const rows = await listWalletTransactions({ from: range.from, to: range.to });
      await saveStatementFile(fileName, buildStatementCsv(rows));
    },
    onSuccess: () => {
      setConfirming(false);
      setDownloadState('done');
    },
    onError: () => setDownloadState('failed'),
  });

  const choosePreset = (next: Preset) => {
    setPreset(next);
    setDownloadState('idle');
    setRangeErrors({});
    if (next !== 'custom') {
      const nextRange = presetRange(Number(next));
      setRange(nextRange);
      setFromText(formatDayInput(nextRange.from));
      setToText(formatDayInput(nextRange.to));
    }
  };

  const applyCustom = () => {
    const checked = validateRange(fromText, toText);
    setRangeErrors({ fromError: checked.fromError, toError: checked.toError });
    if (checked.range) {
      setRange(checked.range);
      setDownloadState('idle');
    }
  };

  const count = transactions.data?.length ?? 0;

  return (
    <>
      <FlowScreen title="Statement History" subtitle="Filter by date and download" onBack={goBack} maxWidth={760}>
        <Card>
          <SectionTitle>Date range</SectionTitle>
          <ChipGroup options={PRESETS} value={preset} onChange={choosePreset} />
          {preset === 'custom' ? (
            <View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Field label="From" value={fromText} onChangeText={setFromText} error={rangeErrors.fromError} placeholder="DD-MM-YYYY" keyboardType="numbers-and-punctuation" maxLength={10} />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="To" value={toText} onChangeText={setToText} error={rangeErrors.toError} placeholder="DD-MM-YYYY" keyboardType="numbers-and-punctuation" maxLength={10} />
                </View>
              </View>
              <ActionButton label="Apply dates" secondary onPress={applyCustom} />
            </View>
          ) : null}
          <Text style={{ color: palette.muted, fontSize: 12, marginTop: preset === 'custom' ? 12 : 0 }}>
            Showing {formatDate(range.from)} to {formatDate(range.to)}
          </Text>
        </Card>

        {transactions.isSuccess ? (
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
            <Card style={{ flex: 1, marginBottom: 0 }}>
              <Text style={{ color: palette.muted, fontSize: 11 }}>Money in</Text>
              <Text style={{ fontSize: 17, fontWeight: '800', color: '#087F72', marginTop: 2 }}>{formatRupees(totals.moneyIn)}</Text>
            </Card>
            <Card style={{ flex: 1, marginBottom: 0 }}>
              <Text style={{ color: palette.muted, fontSize: 11 }}>Money out</Text>
              <Text style={{ fontSize: 17, fontWeight: '800', marginTop: 2 }}>{formatRupees(totals.moneyOut)}</Text>
            </Card>
          </View>
        ) : null}

        {downloadState === 'done' ? <Notice tone="success" title="Statement downloaded" message={`Saved as ${fileName}`} /> : null}
        {downloadState === 'failed' ? <Notice tone="failed" title="Download failed" message={errorMessage(download.error)} /> : null}

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <SectionTitle>{transactions.isSuccess ? `${count} transaction${count === 1 ? '' : 's'}` : 'Transactions'}</SectionTitle>
          </View>
          <TransactionList
            transactions={transactions.data}
            loading={transactions.isPending}
            error={transactions.error}
            onSelect={setSelected}
            emptyMessage="No transactions in this date range."
          />
        </Card>

        <ActionButton
          label="Download statement (CSV)"
          disabled={!transactions.isSuccess || count === 0}
          onPress={() => {
            download.reset();
            setConfirming(true);
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, justifyContent: 'center' }}>
          <Download size={13} color={palette.muted} />
          <Text style={{ color: palette.muted, fontSize: 11 }}>Opens in Excel or Google Sheets</Text>
        </View>
      </FlowScreen>
      <ConfirmSheet
        visible={confirming}
        title="Download statement"
        rows={[
          { label: 'Period', value: `${formatDate(range.from)} to ${formatDate(range.to)}` },
          { label: 'Transactions', value: String(count) },
          { label: 'File', value: 'CSV (spreadsheet)' },
        ]}
        confirmLabel="Download"
        loading={download.isPending}
        error={download.isError ? errorMessage(download.error) : null}
        onConfirm={() => download.mutate()}
        onCancel={() => setConfirming(false)}
      />
      <TransactionDetailSheet tx={selected} onClose={() => setSelected(null)} />
    </>
  );
}
