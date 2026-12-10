import { useState } from 'react';
import { ActivityIndicator, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  ArrowUpFromLine,
  CreditCard,
  Headphones,
  History,
  Landmark,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react-native';
import { IconBadge, SectionHeading, Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import { Card, FlowScreen, useGoBack } from '@/components/payments/ui';
import { TransactionDetailSheet, TransactionList } from '@/components/payments/transactions';
import { ServiceNotLiveError, errorMessage, formatRupees, formatTime } from '@/lib/payments-core';
import { useWalletSummary, useWalletTransactions, type WalletTransaction } from '@/lib/wallet-service';

const ACTIONS: { label: string; icon: LucideIcon; route: '/wallet/add-qr' | '/wallet/add-card' | '/wallet/card-bill' | '/wallet/withdraw-bank' | '/wallet/statement' | '/wallet/support' }[] = [
  { label: 'Add Money via QR', icon: QrCode, route: '/wallet/add-qr' },
  { label: 'Add Money via Credit Card', icon: CreditCard, route: '/wallet/add-card' },
  { label: 'Credit Card Bill Payment', icon: Receipt, route: '/wallet/card-bill' },
  { label: 'Withdraw to Bank', icon: Landmark, route: '/wallet/withdraw-bank' },
  { label: 'Statement History', icon: History, route: '/wallet/statement' },
  { label: 'Contact Support', icon: Headphones, route: '/wallet/support' },
];

export default function WalletScreen() {
  const router = useRouter();
  const goHome = useGoBack('/(tabs)');
  const { width } = useWindowDimensions();
  const columns = width >= 760 ? 6 : 3;
  const summary = useWalletSummary();
  const recent = useWalletTransactions({ limit: 5 });
  const [selected, setSelected] = useState<WalletTransaction | null>(null);

  const notLive = summary.error instanceof ServiceNotLiveError;
  const balanceText = summary.isSuccess ? formatRupees(summary.data.balance) : notLive ? 'Not live yet' : summary.isError ? 'Unavailable' : '…';
  const statusText = summary.isSuccess
    ? `Updated ${formatTime(summary.data.updatedAt)}`
    : notLive
      ? 'The wallet is coming soon.'
      : summary.isError
        ? errorMessage(summary.error)
        : 'Loading your balance…';
  const refreshing = summary.isFetching || recent.isFetching;
  const refresh = () => {
    void summary.refetch();
    void recent.refetch();
  };

  return (
    <>
      <FlowScreen title="Wallet" subtitle="Add, pay and withdraw in one place" onBack={goHome} backLabel="Back to Home" maxWidth={900}>
        <LinearGradient colors={['#102F48', '#194D69']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 26, padding: 22, overflow: 'hidden', marginBottom: 16 }}>
          <View
            pointerEvents="none"
            style={{ position: 'absolute', right: -44, top: -66, width: 230, height: 230, borderRadius: 115, borderColor: '#ffffff0D', borderWidth: 38 }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#C6DAE7', fontSize: 12 }}>Wallet Balance</Text>
              <Text
                accessibilityLabel={`Wallet balance ${balanceText}`}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.5}
                style={{ fontSize: 34, lineHeight: 46, color: '#fff', fontWeight: '800', letterSpacing: -1.2, marginTop: 4 }}
              >
                {balanceText}
              </Text>
              <Text style={{ color: '#9FBBCD', fontSize: 11 }}>{statusText}</Text>
            </View>
            <PressableScale
              accessibilityLabel="Refresh balance"
              disabled={refreshing}
              onPress={refresh}
              style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: '#ffffff1A', alignItems: 'center', justifyContent: 'center' }}
            >
              {refreshing ? <ActivityIndicator color="#fff" size="small" /> : <RefreshCw size={19} color="#fff" />}
            </PressableScale>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
            <PressableScale
              onPress={() => router.push('/wallet/add-money')}
              style={{ flex: 1, minHeight: 48, borderRadius: 15, backgroundColor: palette.mint, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}
            >
              <Plus size={18} color={palette.ink} />
              <Text style={{ fontWeight: '700', fontSize: 13 }}>Add Money</Text>
            </PressableScale>
            <PressableScale
              onPress={() => router.push('/wallet/withdraw')}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 15,
                backgroundColor: '#ffffff14',
                borderWidth: 1,
                borderColor: '#ffffff33',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <ArrowUpFromLine size={17} color="#fff" />
              <Text style={{ fontWeight: '700', fontSize: 13, color: '#fff' }}>Withdraw</Text>
            </PressableScale>
          </View>
        </LinearGradient>

        <Card style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {ACTIONS.map((action, index) => (
              <PressableScale
                key={action.route}
                onPress={() => router.push(action.route)}
                style={{ width: `${100 / columns}%`, alignItems: 'center', paddingHorizontal: 4, paddingVertical: 12, gap: 9 }}
              >
                <IconBadge
                  icon={action.icon}
                  size={48}
                  color={index % 3 === 1 ? palette.teal : index % 3 === 2 ? '#9F682A' : palette.blue}
                  background={index % 3 === 1 ? '#EAF6F1' : index % 3 === 2 ? '#FCF3E6' : '#ECF2FE'}
                />
                <Text style={{ textAlign: 'center', fontWeight: '600', fontSize: 11, lineHeight: 16, minHeight: 32 }}>{action.label}</Text>
              </PressableScale>
            ))}
          </View>
        </Card>

        <Card>
          <SectionHeading title="Recent Activity" action="View all" onPress={() => router.push('/wallet/statement')} />
          <TransactionList
            transactions={recent.data}
            loading={recent.isPending}
            error={recent.error}
            onSelect={setSelected}
            emptyMessage="No activity yet. Add money to get started."
          />
        </Card>
      </FlowScreen>
      <TransactionDetailSheet tx={selected} onClose={() => setSelected(null)} />
    </>
  );
}
