import { Stack } from 'expo-router';

// Opening any wallet page directly (for example a web link) keeps the Wallet screen underneath it.
export const unstable_settings = { initialRouteName: 'index' };

export default function WalletLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
