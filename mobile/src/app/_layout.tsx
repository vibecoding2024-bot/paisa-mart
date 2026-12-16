import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { brandFonts } from '@/components/brand';
import WebAppearance from '@/components/brand/WebAppearance';
import { useColorScheme } from '@/lib/useColorScheme';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useEffect, Component, ReactNode } from 'react';
import { Platform, View, Text } from 'react-native';
import ToastHost from '@/components/ToastHost';

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#002561', fontSize: 16, fontWeight: '600' }}>Something went wrong. Please refresh.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: 'index',
};

// SplashScreen on web causes a persistent overlay — only use on native.
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

const queryClient = new QueryClient();

function RootLayoutNav({ colorScheme }: { colorScheme: 'light' | 'dark' | null | undefined }) {
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="otp" options={{ headerShown: false }} />
        <Stack.Screen name="unlock" options={{ headerShown: false }} />
        <Stack.Screen name="mpin-setup" options={{ headerShown: false }} />
        <Stack.Screen name="basic-info" options={{ headerShown: false }} />
        <Stack.Screen name="guest-preview" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="kyc" options={{ headerShown: false }} />
        <Stack.Screen name="bank-details" options={{ headerShown: false }} />
        <Stack.Screen name="wallet-add-money" options={{ headerShown: false }} />
        <Stack.Screen name="wallet-transfer" options={{ headerShown: false }} />
        <Stack.Screen name="wallet-statement" options={{ headerShown: false }} />
        <Stack.Screen name="support" options={{ headerShown: false }} />
        <Stack.Screen name="chat" options={{ headerShown: false }} />
        <Stack.Screen name="browser" options={{ headerShown: false }} />
        <Stack.Screen name="admin/index" options={{ headerShown: false }} />
        <Stack.Screen name="admin/(dashboard)" options={{ headerShown: false }} />
        <Stack.Screen name="share-card" options={{ headerShown: false }} />
        <Stack.Screen name="service-application" options={{ headerShown: false }} />
        <Stack.Screen name="cash-cards" options={{ headerShown: false }} />
        <Stack.Screen name="recharge-bills" options={{ headerShown: false }} />
        <Stack.Screen name="travel-tickets" options={{ headerShown: false }} />
        <Stack.Screen name="wallet" options={{ headerShown: false }} />
        <Stack.Screen name="bbps" options={{ headerShown: false }} />
        <Stack.Screen name="travel/flights" options={{ headerShown: false }} />
        <Stack.Screen name="travel/hotels" options={{ headerShown: false }} />
        <Stack.Screen name="travel/bus" options={{ headerShown: false }} />
        <Stack.Screen name="travel/train" options={{ headerShown: false }} />
        <Stack.Screen name="home-loan-applications" options={{ headerShown: false }} />
        <Stack.Screen name="home-loans-details" options={{ headerShown: false }} />
        <Stack.Screen name="business-loans-details" options={{ headerShown: false }} />
        <Stack.Screen name="personal-loan-application-status" options={{ headerShown: false }} />
          <Stack.Screen name="personal-loans-details" options={{ headerShown: false }} />
        <Stack.Screen name="vehicle-loans-details" options={{ headerShown: false }} />
        <Stack.Screen name="health-insurance-members" options={{ headerShown: false }} />
        <Stack.Screen name="health-insurance-details" options={{ headerShown: false }} />
        <Stack.Screen name="motor-insurance-details" options={{ headerShown: false }} />
        <Stack.Screen name="life-insurance-details" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
      </Stack>
    </ThemeProvider>
  );
}



export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts(brandFonts);

  useEffect(() => {
    if (Platform.OS !== 'web' && (fontsLoaded || fontError)) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  const content = (
    <>
      <WebAppearance />
      <StatusBar style="dark" />
      <RootLayoutNav colorScheme={colorScheme} />
      <ToastHost />
    </>
  );

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          {Platform.OS === 'web' ? content : <KeyboardProvider>{content}</KeyboardProvider>}
        </GestureHandlerRootView>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
