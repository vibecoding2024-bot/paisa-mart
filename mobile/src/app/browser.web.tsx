import { useLocalSearchParams, useRouter } from "expo-router";
import { ExternalLink, Globe2, RotateCw, X } from "lucide-react-native";
import { createElement, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

function getValidWebUrl(value?: string): string | undefined {
  if (!value) return undefined;

  try {
    const parsedUrl = new URL(value);
    return parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:"
      ? parsedUrl.href
      : undefined;
  } catch {
    return undefined;
  }
}

export default function BrowserWebScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { url, title } = useLocalSearchParams<{ url?: string; title?: string }>();
  const webUrl = getValidWebUrl(url);
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  if (!webUrl) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top, alignItems: "center", justifyContent: "center", backgroundColor: "#F7F8FA", paddingHorizontal: 28 }}>
        <Globe2 size={30} color="#E78000" />
        <Text style={{ marginTop: 14, color: "#1F3348", fontSize: 17, fontWeight: "800" }}>This link can’t be opened</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 20, paddingHorizontal: 16, height: 44, justifyContent: "center", borderRadius: 14, backgroundColor: "#123A68" }}>
          <Text style={{ color: "#fff", fontWeight: "700" }}>Return to chat</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      <View style={{ paddingTop: insets.top + 7, paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: 1, borderColor: "#E8EDF2", backgroundColor: "#fff" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable accessibilityLabel="Close browser" onPress={() => router.back()} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: "#F3F5F7", alignItems: "center", justifyContent: "center" }}>
            <X size={20} color="#1A2A3A" />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: "#1A2A3A", fontSize: 14, fontWeight: "800" }}>{title || "Website"}</Text>
            <Text numberOfLines={1} style={{ color: "#7B8999", fontSize: 11, marginTop: 2 }}>{webUrl.replace(/^https?:\/\//, "")}</Text>
          </View>
          <Pressable accessibilityLabel="Open in browser" onPress={() => Linking.openURL(webUrl)} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: "#FFF2E1", alignItems: "center", justifyContent: "center" }}>
            <ExternalLink size={18} color="#D87800" />
          </Pressable>
        </View>
      </View>
      <View style={{ flex: 1, position: "relative" }}>
        {createElement("iframe", {
          key: reloadKey,
          src: webUrl,
          title: title || "Website",
          sandbox: "allow-forms allow-scripts allow-popups",
          onLoad: () => setIsLoading(false),
          style: { width: "100%", height: "100%", border: 0, backgroundColor: "#fff" },
        })}
        {isLoading ? (
          <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, padding: 12, backgroundColor: "#FFF8EF" }}>
            <Text style={{ color: "#8A5A21", fontSize: 12, textAlign: "center" }}>
              Loading page… Some websites block embedded viewing; use Open in browser if the page stays blank.
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: 34, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 14), flexDirection: "row", justifyContent: "center", alignItems: "center", backgroundColor: "#fff", borderTopWidth: 1, borderColor: "#E8EDF2" }}>
        <Pressable accessibilityLabel="Reload page" onPress={() => { setIsLoading(true); setReloadKey((key) => key + 1); }} style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "#F4F6F8", alignItems: "center", justifyContent: "center" }}>
          <RotateCw size={18} color="#1A2A3A" />
        </Pressable>
      </View>
    </View>
  );
}
