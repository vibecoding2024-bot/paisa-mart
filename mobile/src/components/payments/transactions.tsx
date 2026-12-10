import { ActivityIndicator, View } from 'react-native';
import { ArrowDownLeft, ArrowUpRight, Receipt } from 'lucide-react-native';
import { Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import { InfoRows, Notice, ResultPanel, Sheet, StatusPill, type InfoRow } from '@/components/payments/ui';
import { errorMessage, formatDateTime, formatRupees, ServiceNotLiveError } from '@/lib/payments-core';
import { TX_KIND_LABELS, type WalletTransaction } from '@/lib/wallet-service';

const signedAmount = (tx: WalletTransaction) => `${tx.direction === 'credit' ? '+' : '−'}${formatRupees(tx.amount)}`;

export function TransactionRow({ tx, onPress, first }: { tx: WalletTransaction; onPress: () => void; first?: boolean }) {
  const credit = tx.direction === 'credit';
  const Icon = tx.kind === 'bill_payment' ? Receipt : credit ? ArrowDownLeft : ArrowUpRight;
  return (
    <PressableScale
      accessibilityLabel={`${tx.title}, ${signedAmount(tx)}, ${tx.status}, ${formatDateTime(tx.createdAt)}`}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: palette.line }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 13,
          backgroundColor: credit ? '#E3F6EE' : '#EEF3F8',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon size={18} color={credit ? '#087F72' : palette.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700' }}>
          {tx.title}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 11, color: palette.muted, marginTop: 2 }}>
          {tx.detail} · {formatDateTime(tx.createdAt)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text
          style={{
            fontSize: 13,
            fontWeight: '800',
            color: tx.status === 'failed' ? palette.muted : credit ? '#087F72' : palette.ink,
            textDecorationLine: tx.status === 'failed' ? 'line-through' : 'none',
          }}
        >
          {signedAmount(tx)}
        </Text>
        <StatusPill status={tx.status} />
      </View>
    </PressableScale>
  );
}

/** Loading, error, empty and list states for wallet activity. */
export function TransactionList({
  transactions,
  loading,
  error,
  onSelect,
  emptyMessage = 'No transactions yet.',
}: {
  transactions: WalletTransaction[] | undefined;
  loading: boolean;
  error: unknown;
  onSelect: (tx: WalletTransaction) => void;
  emptyMessage?: string;
}) {
  if (loading) {
    return (
      <View style={{ paddingVertical: 24, alignItems: 'center' }}>
        <ActivityIndicator color={palette.blue} />
      </View>
    );
  }
  if (error) {
    return error instanceof ServiceNotLiveError ? (
      <Text style={{ color: palette.muted, fontSize: 12, paddingVertical: 12 }}>No activity yet. The wallet is not live.</Text>
    ) : (
      <Notice tone="failed" title="Could not load activity" message={errorMessage(error)} />
    );
  }
  if (!transactions?.length) {
    return <Text style={{ color: palette.muted, fontSize: 12, paddingVertical: 12 }}>{emptyMessage}</Text>;
  }
  return (
    <View>
      {transactions.map((tx, index) => (
        <TransactionRow key={tx.id} tx={tx} first={index === 0} onPress={() => onSelect(tx)} />
      ))}
    </View>
  );
}

/** Success or failure screen after a wallet transaction, with a receipt-style summary. */
export function TransactionResult({
  tx,
  successTitle,
  successMessage,
  rows = [],
  onDone,
  againLabel,
  onAgain,
}: {
  tx: WalletTransaction;
  successTitle: string;
  successMessage: string;
  rows?: InfoRow[];
  onDone: () => void;
  againLabel: string;
  onAgain: () => void;
}) {
  const ok = tx.status === 'success';
  return (
    <ResultPanel
      status={tx.status}
      title={ok ? successTitle : 'Transaction failed'}
      message={ok ? successMessage : tx.failureReason ?? 'The transaction did not go through. No money was moved.'}
      rows={[
        { label: 'Amount', value: formatRupees(tx.amount), strong: true },
        ...rows,
        { label: 'Status', value: ok ? 'Success' : tx.status === 'pending' ? 'Pending' : 'Failed' },
        { label: 'Reference', value: tx.reference },
        { label: 'Date & time', value: formatDateTime(tx.createdAt) },
      ]}
      primaryLabel="Back to Wallet"
      onPrimary={onDone}
      secondaryLabel={ok ? againLabel : 'Try again'}
      onSecondary={onAgain}
    />
  );
}

export function TransactionDetailSheet({ tx, onClose }: { tx: WalletTransaction | null; onClose: () => void }) {
  const rows: InfoRow[] = tx
    ? [
        { label: 'Amount', value: signedAmount(tx), strong: true },
        { label: 'Type', value: TX_KIND_LABELS[tx.kind] },
        { label: 'Status', value: tx.status === 'success' ? 'Success' : tx.status === 'pending' ? 'Pending' : 'Failed' },
        { label: 'Details', value: tx.detail },
        { label: 'Date & time', value: formatDateTime(tx.createdAt) },
        { label: 'Reference', value: tx.reference },
        ...(tx.fee > 0 ? [{ label: 'Card fee (paid on top)', value: formatRupees(tx.fee) }] : []),
        ...(tx.failureReason ? [{ label: 'Reason', value: tx.failureReason }] : []),
      ]
    : [];
  return (
    <Sheet visible={tx !== null} onClose={onClose} title="Transaction details">
      <View style={{ backgroundColor: palette.canvas, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 4 }}>
        <InfoRows rows={rows} />
      </View>
    </Sheet>
  );
}
