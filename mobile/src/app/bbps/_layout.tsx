import { Redirect, Stack } from 'expo-router';
import { WALLET_BBPS_ENABLED } from '@/lib/payments-core';

// Opening a bill page directly (for example a web link) keeps the BBPS Services screen underneath it.
export const unstable_settings = { initialRouteName: 'index' };

export default function BbpsLayout() {
  // Feature flag off (the default): BBPS Services is hidden, so a direct link goes back to Home.
  if (!WALLET_BBPS_ENABLED) return <Redirect href="/(tabs)" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
