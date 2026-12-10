import { Stack } from 'expo-router';

// Opening a bill page directly (for example a web link) keeps the BBPS Services screen underneath it.
export const unstable_settings = { initialRouteName: 'index' };

export default function BbpsLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
