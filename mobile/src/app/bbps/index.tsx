import { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Car,
  CreditCard,
  Droplet,
  Flame,
  HandCoins,
  PhoneCall,
  Satellite,
  ShieldCheck,
  Smartphone,
  Tv,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import NoPayout_TCGate from '@/components/NoPayout_TCGate';
import { DemoModeBanner, useGoBack } from '@/components/payments/ui';
import { BBPS_CATEGORIES, BBPS_GROUPS, type BbpsCategoryId } from '@/lib/bbps-service';

const TILE_STYLE: Record<BbpsCategoryId, { icon: LucideIcon; color: string; background: string }> = {
  electricity: { icon: Zap, color: '#C77700', background: '#FFF4DF' },
  'credit-card': { icon: CreditCard, color: palette.blue, background: '#EAF1FF' },
  'loan-repayment': { icon: HandCoins, color: palette.teal, background: '#E3F6EE' },
  water: { icon: Droplet, color: '#0B8BB0', background: '#E4F6FB' },
  gas: { icon: Flame, color: '#D9541E', background: '#FFEEE6' },
  fastag: { icon: Car, color: '#6D3FD6', background: '#F1ECFF' },
  broadband: { icon: Wifi, color: palette.blue, background: '#EAF1FF' },
  dth: { icon: Satellite, color: '#C4316F', background: '#FDEBF3' },
  'mobile-prepaid': { icon: Smartphone, color: palette.blue, background: '#EAF1FF' },
  'mobile-postpaid': { icon: PhoneCall, color: palette.teal, background: '#E3F6EE' },
  'cable-tv': { icon: Tv, color: '#9F682A', background: '#FCF3E6' },
};

export default function BbpsServicesScreen() {
  const router = useRouter();
  const goHome = useGoBack('/(tabs)');
  const { width } = useWindowDimensions();
  const compact = width < 380;
  // Same no-payout acknowledgement the previous Recharge & Pay Bills screen required.
  const [accepted, setAccepted] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <NoPayout_TCGate visible={!accepted} module="recharge-bills" onAccept={() => setAccepted(true)} onDecline={goHome} />
      {accepted && (
        <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#0E52D0' }}>
          <ScrollView style={{ flex: 1, backgroundColor: palette.canvas }} contentContainerStyle={{ paddingBottom: 36 }} showsVerticalScrollIndicator={false}>
            <LinearGradient
              colors={['#0E52D0', palette.blue]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden' }}
            >
              <View
                pointerEvents="none"
                style={{ position: 'absolute', right: -50, top: -70, width: 220, height: 220, borderRadius: 110, borderColor: '#ffffff12', borderWidth: 36 }}
              />
              <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: compact ? 16 : 24, paddingTop: 14, paddingBottom: 30 }}>
                <PressableScale
                  accessibilityLabel="Back to Home"
                  onPress={goHome}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 44, marginBottom: 10 }}
                >
                  <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: '#ffffff1F', alignItems: 'center', justifyContent: 'center' }}>
                    <ArrowLeft size={19} color="#fff" />
                  </View>
                  <Text style={{ color: '#E4EDFF', fontSize: 13, fontWeight: '600' }}>Home</Text>
                </PressableScale>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={{ color: '#fff', fontSize: compact ? 24 : 27, fontWeight: '800', letterSpacing: -0.8 }}>
                      BBPS Services
                    </Text>
                    <Text style={{ color: '#D6E4FF', fontSize: 13, marginTop: 4 }}>Pay Your Bills Anytime, Anywhere</Text>
                  </View>
                  <View
                    accessibilityLabel="Safe and Secure"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      backgroundColor: '#ffffff21',
                      borderColor: '#ffffff40',
                      borderWidth: 1,
                      borderRadius: 999,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      marginTop: 4,
                    }}
                  >
                    <ShieldCheck size={14} color={palette.mint} />
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Safe & Secure</Text>
                  </View>
                </View>
              </View>
            </LinearGradient>

            <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: compact ? 12 : 20, paddingTop: 18 }}>
              <DemoModeBanner />
              {BBPS_GROUPS.map((group) => (
                <View key={group.id} style={{ marginBottom: 20 }}>
                  <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '800', letterSpacing: -0.4, marginBottom: 10, marginLeft: 4 }}>
                    {group.title}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {BBPS_CATEGORIES.filter((category) => category.group === group.id).map((category) => {
                      const tile = TILE_STYLE[category.id];
                      return (
                        <View key={category.id} style={{ width: `${100 / group.columns}%`, padding: compact ? 4 : 5 }}>
                          <PressableScale
                            accessibilityLabel={category.label}
                            onPress={() => router.push({ pathname: '/bbps/[category]', params: { category: category.id } })}
                            style={{
                              backgroundColor: '#fff',
                              borderRadius: 20,
                              borderWidth: 1,
                              borderColor: palette.line,
                              minHeight: compact ? 98 : 108,
                              alignItems: 'center',
                              justifyContent: 'flex-start',
                              paddingTop: 14,
                              paddingBottom: 10,
                              paddingHorizontal: 4,
                              gap: 8,
                              shadowColor: '#0F2A44',
                              shadowOpacity: 0.05,
                              shadowRadius: 10,
                              shadowOffset: { width: 0, height: 3 },
                              elevation: 1,
                            }}
                          >
                            <View
                              style={{
                                width: compact ? 40 : 46,
                                height: compact ? 40 : 46,
                                borderRadius: 999,
                                backgroundColor: tile.background,
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <tile.icon size={compact ? 19 : 22} color={tile.color} strokeWidth={1.9} />
                            </View>
                            <Text style={{ textAlign: 'center', fontSize: compact ? 10 : 11, lineHeight: compact ? 14 : 15, fontWeight: '600' }}>{category.label}</Text>
                          </PressableScale>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>
        </SafeAreaView>
      )}
    </View>
  );
}
