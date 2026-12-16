import { useRouter } from "expo-router";
import {
  ArrowLeft,
  BookOpen,
  CreditCard,
  Landmark,
  LifeBuoy,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react-native";
import { View } from "react-native";
import {
  ActionButton,
  IconBadge,
  Page,
  palette,
  ScreenHeader,
  SectionHeading,
  Surface,
  Typography as Text,
} from "@/components/brand";
import PressableScale from "@/components/PressableScale";

const PREVIEW_AREAS = [
  {
    icon: Landmark,
    title: "Loans",
    detail: "Explore personal, home, vehicle, and business loan categories.",
  },
  {
    icon: CreditCard,
    title: "Cards and banking",
    detail: "See the kinds of banking and card services available in Paisa Mart.",
  },
  {
    icon: ShieldCheck,
    title: "Insurance",
    detail: "Preview health, life, and motor insurance categories.",
  },
  {
    icon: BookOpen,
    title: "Learning",
    detail: "Get an introduction to financial products and customer support.",
  },
];

export default function GuestPreviewScreen() {
  const router = useRouter();

  return (
    <Page>
      <PressableScale
        accessibilityLabel="Back to sign in"
        onPress={() => router.replace("/")}
        style={{
          alignSelf: "flex-start",
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          marginBottom: 18,
        }}
      >
        <ArrowLeft size={18} color={palette.blue} />
        <Text style={{ color: palette.blue, fontWeight: "700", fontSize: 13 }}>
          Back to sign in
        </Text>
      </PressableScale>

      <ScreenHeader
        eyebrow="Guest preview · read only"
        title="Explore Paisa Mart"
        subtitle="Preview the app’s financial product and learning areas without creating an account."
        icon={Landmark}
      />

      <SectionHeading
        title="What you can explore"
        detail="A guided overview using sample content only."
      />
      <View style={{ gap: 12, marginBottom: 22 }}>
        {PREVIEW_AREAS.map((area) => (
          <Surface
            key={area.title}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
            }}
          >
            <IconBadge icon={area.icon} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: "700" }}>
                {area.title}
              </Text>
              <Text
                style={{
                  color: palette.muted,
                  fontSize: 12,
                  lineHeight: 19,
                  marginTop: 4,
                }}
              >
                {area.detail}
              </Text>
            </View>
          </Surface>
        ))}
      </View>

      <Surface
        style={{
          backgroundColor: "#FFF8EE",
          borderColor: "#F1E3CE",
          marginBottom: 22,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <IconBadge
            icon={LockKeyhole}
            color="#916222"
            background="#F6E8D0"
          />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: "700" }}>
              Protected features stay locked
            </Text>
            <Text
              style={{
                color: "#78664D",
                fontSize: 12,
                lineHeight: 19,
                marginTop: 5,
              }}
            >
              Guest access does not expose personal data or allow applications,
              KYC, wallet, payout, or account actions.
            </Text>
          </View>
        </View>
      </Surface>

      <Surface style={{ marginBottom: 20 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <IconBadge icon={LifeBuoy} background="#EAF5EF" color={palette.teal} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: "700" }}>
              Need account access?
            </Text>
            <Text
              style={{
                color: palette.muted,
                fontSize: 12,
                lineHeight: 19,
                marginTop: 5,
              }}
            >
              Sign in with a mobile number to use account features.
            </Text>
          </View>
        </View>
      </Surface>

      <ActionButton
        label="Sign in with mobile number"
        onPress={() => router.replace("/")}
      />
    </Page>
  );
}
