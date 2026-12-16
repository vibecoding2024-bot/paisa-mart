import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowLeft, ArrowUp, Globe2, Sparkles, ExternalLink } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { askBrowserChat, type BrowserChatMessage, type BrowserChatSource } from "@/lib/browser-chat-api";

type ChatTurn = BrowserChatMessage & { id: string; sources?: BrowserChatSource[] };

export default function ChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const [draft, setDraft] = useState("");
  const [browse, setBrowse] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const mutation = useMutation({
    mutationFn: ({ history, useBrowser }: { history: BrowserChatMessage[]; useBrowser: boolean }) =>
      askBrowserChat(history, useBrowser),
    onSuccess: (reply) => {
      setTurns((current) => current.map((turn) =>
        turn.id === "pending" ? { ...turn, id: `assistant-${Date.now()}`, content: reply.text, sources: reply.sources } : turn,
      ));
    },
    onError: (error) => {
      setTurns((current) => current.map((turn) =>
        turn.id === "pending" ? { ...turn, id: `assistant-${Date.now()}`, content: error.message } : turn,
      ));
    },
  });
  const history = useMemo(() => turns.filter((turn) => turn.id !== "pending").map(({ role, content }) => ({ role, content })), [turns]);

  const send = (text = draft) => {
    const question = text.trim();
    if (!question || mutation.isPending) return;
    const nextHistory: BrowserChatMessage[] = [...history, { role: "user", content: question }];
    setTurns((current) => [
      ...current.filter((turn) => turn.id !== "pending"),
      { id: `user-${Date.now()}`, role: "user", content: question },
      { id: "pending", role: "assistant", content: "" },
    ]);
    setDraft("");
    mutation.mutate({ history: nextHistory, useBrowser: browse });
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#F7F8FA" }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
    >
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 18, paddingBottom: 14, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E9EDF2" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Pressable accessibilityLabel="Go back" onPress={() => router.back()} style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "#F3F5F7", alignItems: "center", justifyContent: "center" }}>
            <ArrowLeft size={20} color="#1A2A3A" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ color: "#122235", fontSize: 18, fontWeight: "800" }}>Paisa assistant</Text>
            <Text style={{ color: "#758397", fontSize: 12, marginTop: 2 }}>Ask anything, get clear answers</Text>
          </View>
          <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: "#FFF3E4", alignItems: "center", justifyContent: "center" }}>
            <Sparkles size={19} color="#E78000" />
          </View>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 18, paddingBottom: 28, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {turns.length === 0 ? (
          <View style={{ flex: 1, justifyContent: "center", paddingBottom: 50 }}>
            <View style={{ width: 54, height: 54, borderRadius: 18, backgroundColor: "#FFF0DB", alignItems: "center", justifyContent: "center", marginBottom: 18 }}>
              <Globe2 size={25} color="#E78000" />
            </View>
            <Text style={{ color: "#122235", fontSize: 27, fontWeight: "800", lineHeight: 33, maxWidth: 300 }}>Good questions deserve current answers.</Text>
            <Text style={{ color: "#758397", fontSize: 14, lineHeight: 21, marginTop: 9, marginBottom: 24 }}>Turn on Browse to search the web and see where the answer came from.</Text>
            {["What’s new in personal loan rates?", "Explain health insurance in simple terms", "How can I improve my credit score?"].map((suggestion) => (
              <Pressable key={suggestion} onPress={() => send(suggestion)} style={{ padding: 14, borderRadius: 15, backgroundColor: "#fff", borderWidth: 1, borderColor: "#E8ECF1", marginBottom: 9 }}>
                <Text style={{ color: "#34465B", fontSize: 13, fontWeight: "600" }}>{suggestion}</Text>
              </Pressable>
            ))}
          </View>
        ) : turns.map((turn) => (
          <View key={turn.id} style={{ alignSelf: turn.role === "user" ? "flex-end" : "stretch", maxWidth: turn.role === "user" ? "88%" : "100%", marginBottom: 14 }}>
            {turn.id === "pending" && mutation.isPending ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 9, padding: 14 }}><ActivityIndicator color="#E78000" /><Text style={{ color: "#758397", fontSize: 13 }}>{browse ? "Searching and thinking…" : "Thinking…"}</Text></View>
            ) : (
              <View style={{ padding: 15, borderRadius: 18, backgroundColor: turn.role === "user" ? "#123A68" : "#fff", borderBottomRightRadius: turn.role === "user" ? 5 : 18, borderBottomLeftRadius: turn.role === "assistant" ? 5 : 18, borderWidth: turn.role === "assistant" ? 1 : 0, borderColor: "#E9EDF2" }}>
                <Text selectable style={{ color: turn.role === "user" ? "#fff" : "#24364B", fontSize: 14, lineHeight: 21 }}>{turn.content}</Text>
                {turn.sources?.map((source) => (
                  <Pressable
                    key={source.url}
                    onPress={() => router.push({ pathname: "/browser", params: { url: source.url, title: source.title } })}
                    style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#EDF0F3" }}
                  >
                    <Globe2 size={14} color="#E78000" /><Text numberOfLines={1} style={{ flex: 1, color: "#285B8C", fontSize: 12, fontWeight: "600" }}>{source.title}</Text><ExternalLink size={13} color="#758397" />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E9EDF2" }}>
        <Pressable onPress={() => setBrowse((value) => !value)} accessibilityRole="switch" accessibilityState={{ checked: browse }} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 11, height: 32, borderRadius: 16, backgroundColor: browse ? "#FFF3E4" : "#F2F4F6", marginBottom: 9 }}>
          <Globe2 size={15} color={browse ? "#D77900" : "#8591A0"} /><Text style={{ color: browse ? "#AA5D00" : "#68778A", fontSize: 12, fontWeight: "700" }}>Browse {browse ? "on" : "off"}</Text>
        </Pressable>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 9, minHeight: 52, borderRadius: 19, backgroundColor: "#F5F6F8", borderWidth: 1, borderColor: "#E7EBEF", paddingHorizontal: 13, paddingVertical: 7 }}>
          <TextInput
            accessibilityLabel="Message Paisa assistant"
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => send()}
            placeholder="Ask a question…"
            placeholderTextColor="#98A3B0"
            multiline
            maxLength={2000}
            editable={!mutation.isPending}
            returnKeyType="send"
            style={{ flex: 1, color: "#1D2D40", fontSize: 14, lineHeight: 20, maxHeight: 100, paddingTop: 8, paddingBottom: 6 }}
          />
          <Pressable accessibilityLabel="Send message" disabled={!draft.trim() || mutation.isPending} onPress={() => send()} style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: draft.trim() ? "#E98100" : "#D9DEE4", alignItems: "center", justifyContent: "center" }}>
            <ArrowUp size={19} color="#fff" strokeWidth={2.5} />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
