import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, Globe2, RotateCw, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

export default function BrowserScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { url, title } = useLocalSearchParams<{ url?: string; title?: string }>();
  const webViewRef = useRef<WebView>(null);
  const [currentUrl, setCurrentUrl] = useState(url ?? "");
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const onNavigationStateChange = (state: WebViewNavigation) => {
    setCurrentUrl(state.url);
    setCanGoBack(state.canGoBack);
    setCanGoForward(state.canGoForward);
  };

  if (!url || !/^https?:\/\//i.test(url)) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top, alignItems: "center", justifyContent: "center", backgroundColor: "#F7F8FA", paddingHorizontal: 28 }}>
        <Globe2 size={30} color="#E78000" />
        <Text style={{ marginTop: 14, color: "#1F3348", fontSize: 17, fontWeight: "800" }}>This link can’t be opened</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 20, paddingHorizontal: 16, height: 44, justifyContent: "center", borderRadius: 14, backgroundColor: "#123A68" }}><Text style={{ color: "#fff", fontWeight: "700" }}>Return to chat</Text></Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      <View style={{ paddingTop: insets.top + 7, paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: 1, borderColor: "#E8EDF2", backgroundColor: "#fff" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable accessibilityLabel="Close browser" onPress={() => router.back()} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: "#F3F5F7", alignItems: "center", justifyContent: "center" }}><X size={20} color="#1A2A3A" /></Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: "#1A2A3A", fontSize: 14, fontWeight: "800" }}>{title || "Website"}</Text>
            <Text numberOfLines={1} style={{ color: "#7B8999", fontSize: 11, marginTop: 2 }}>{currentUrl.replace(/^https?:\/\//, "")}</Text>
          </View>
          <Pressable accessibilityLabel="Open in browser" onPress={() => Linking.openURL(currentUrl)} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: "#FFF2E1", alignItems: "center", justifyContent: "center" }}><ExternalLink size={18} color="#D87800" /></Pressable>
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <WebView
          ref={webViewRef}
          source={{ uri: url }}
          startInLoadingState
          onLoadStart={() => setIsLoading(true)}
          onLoadEnd={() => setIsLoading(false)}
          onNavigationStateChange={onNavigationStateChange}
          renderLoading={() => <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" }}><ActivityIndicator color="#E78000" /></View>}
        />
        {isLoading ? <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: "#FFE4C0" }}><View style={{ height: 3, width: "45%", backgroundColor: "#E78000" }} /></View> : null}
      </View>
      <View style={{ paddingHorizontal: 34, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 14), flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#fff", borderTopWidth: 1, borderColor: "#E8EDF2" }}>
        <Pressable accessibilityLabel="Go back" disabled={!canGoBack} onPress={() => webViewRef.current?.goBack()} style={{ opacity: canGoBack ? 1 : 0.3 }}><ChevronLeft size={25} color="#1A2A3A" /></Pressable>
        <Pressable accessibilityLabel="Reload page" onPress={() => webViewRef.current?.reload()} style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "#F4F6F8", alignItems: "center", justifyContent: "center" }}><RotateCw size={18} color="#1A2A3A" /></Pressable>
        <Pressable accessibilityLabel="Go forward" disabled={!canGoForward} onPress={() => webViewRef.current?.goForward()} style={{ opacity: canGoForward ? 1 : 0.3 }}><ChevronRight size={25} color="#1A2A3A" /></Pressable>
      </View>
    </View>
  );
}
