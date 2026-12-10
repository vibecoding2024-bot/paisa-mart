/**
 * Shared building blocks for the Wallet and BBPS screens. New components only: they reuse the brand
 * palette, typography and buttons from components/brand without changing them.
 */
import { useCallback, useState, type ReactNode } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useRouter, type Href } from 'expo-router';
import {
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock,
  FlaskConical,
  Info,
  Search,
  Square,
  TriangleAlert,
  X,
} from 'lucide-react-native';
import { ActionButton, Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import { IS_PAYMENTS_DEMO } from '@/lib/payments-core';

export const tones = {
  success: { color: '#087F72', background: '#E3F6EE', border: '#BFE8D6' },
  failed: { color: '#C2372F', background: '#FDECEC', border: '#F6CACA' },
  pending: { color: '#A15C00', background: '#FFF4E0', border: '#F5DDB0' },
  info: { color: palette.blue, background: '#EAF1FF', border: '#D3E2FD' },
} as const;

/** Back that returns to the previous screen, or to `fallback` when the page was opened directly. */
export function useGoBack(fallback: Href) {
  const router = useRouter();
  return useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(fallback);
  }, [router, fallback]);
}

function FormScroll({ children }: { children: ReactNode }) {
  const props = {
    style: { flex: 1 },
    showsVerticalScrollIndicator: false,
    keyboardShouldPersistTaps: 'handled' as const,
    keyboardDismissMode: 'on-drag' as const,
    contentContainerStyle: { flexGrow: 1 },
  };
  // KeyboardProvider is only mounted on native (see the root layout).
  if (Platform.OS === 'web') return <ScrollView {...props}>{children}</ScrollView>;
  return (
    <KeyboardAwareScrollView {...props} bottomOffset={24}>
      {children}
    </KeyboardAwareScrollView>
  );
}

export function BackButton({ onPress, label = 'Back' }: { onPress: () => void; label?: string }) {
  return (
    <PressableScale
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 44,
        height: 44,
        borderRadius: 15,
        backgroundColor: '#fff',
        borderWidth: 1,
        borderColor: palette.line,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <ArrowLeft size={20} color={palette.ink} />
    </PressableScale>
  );
}

/** Page frame for every wallet and bill-payment step: back button, title, demo banner, keyboard-safe scroll. */
export function FlowScreen({
  title,
  subtitle,
  onBack,
  backLabel,
  children,
  maxWidth = 640,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  backLabel?: string;
  children: ReactNode;
  maxWidth?: number;
}) {
  const { width } = useWindowDimensions();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: palette.canvas }}>
      <FormScroll>
        <View
          style={{
            width: '100%',
            maxWidth,
            alignSelf: 'center',
            paddingHorizontal: width < 380 ? 16 : 24,
            paddingTop: 18,
            paddingBottom: 40,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 }}>
            <BackButton onPress={onBack} label={backLabel} />
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '800', letterSpacing: -0.6 }}>
                {title}
              </Text>
              {subtitle ? <Text style={{ color: palette.muted, fontSize: 12, marginTop: 2 }}>{subtitle}</Text> : null}
            </View>
          </View>
          <DemoModeBanner />
          {children}
        </View>
      </FormScroll>
    </SafeAreaView>
  );
}

/**
 * Always visible on wallet and bill-payment screens. Demo builds use sample data; production builds say
 * plainly that the service is not live, so nobody mistakes a placeholder for a real payment.
 */
export function DemoModeBanner() {
  const demo = IS_PAYMENTS_DEMO;
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: 'row',
        gap: 10,
        alignItems: 'flex-start',
        backgroundColor: demo ? '#FFF6E5' : '#EEF3F8',
        borderColor: demo ? '#F2D39A' : palette.line,
        borderWidth: 1,
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 11,
        marginBottom: 18,
      }}
    >
      {demo ? <FlaskConical size={17} color="#9A5B00" /> : <Info size={17} color={palette.muted} />}
      <Text style={{ flex: 1, fontSize: 12, lineHeight: 18, color: demo ? '#7A4A00' : palette.muted }}>
        <Text style={{ fontSize: 12, fontWeight: '700', color: demo ? '#7A4A00' : palette.ink }}>
          {demo ? 'Demo mode. ' : 'Coming soon. '}
        </Text>
        {demo
          ? 'Sample data only. No real money moves and no real bill is paid.'
          : 'Wallet and bill payments are not live yet. Nothing on this page moves money.'}
      </Text>
    </View>
  );
}

/** Quiet button for Cancel and similar actions; the shared ActionButton always shows a forward arrow. */
export function QuietButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={{ minHeight: 52, borderRadius: 16, borderWidth: 1.5, borderColor: palette.line, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 }}
    >
      <Text style={{ fontSize: 14, fontWeight: '700', color: disabled ? '#98A8B7' : palette.ink }}>{label}</Text>
    </PressableScale>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: palette.line, padding: 18, marginBottom: 16 }, style]}>
      {children}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={{ fontSize: 15, fontWeight: '800', letterSpacing: -0.3, marginBottom: 12 }}>{children}</Text>;
}

export function Field({
  label,
  value,
  onChangeText,
  error,
  hint,
  placeholder,
  keyboardType = 'default',
  maxLength,
  autoCapitalize = 'none',
  prefix,
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string | null;
  hint?: string;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  autoCapitalize?: 'none' | 'characters' | 'words' | 'sentences';
  prefix?: string;
  multiline?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', marginBottom: 7 }}>{label}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          minHeight: multiline ? 110 : 52,
          borderRadius: 15,
          borderWidth: 1.5,
          borderColor: error ? tones.failed.color : focused ? palette.blue : palette.line,
          backgroundColor: '#fff',
          paddingHorizontal: 14,
        }}
      >
        {prefix ? <Text style={{ fontSize: 17, fontWeight: '700', marginRight: 6, color: palette.ink }}>{prefix}</Text> : null}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#98A8B7"
          keyboardType={keyboardType}
          maxLength={maxLength}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          multiline={multiline}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            flex: 1,
            fontSize: prefix ? 17 : 15,
            fontWeight: prefix ? '700' : '400',
            color: palette.ink,
            paddingVertical: multiline ? 12 : 10,
            minHeight: multiline ? 106 : undefined,
            textAlignVertical: multiline ? 'top' : 'center',
          }}
        />
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={{ color: tones.failed.color, fontSize: 11, marginTop: 6 }}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={{ color: palette.muted, fontSize: 11, marginTop: 6 }}>{hint}</Text>
      ) : null}
    </View>
  );
}

/** Amount input with ₹ prefix and quick-pick chips. Only digits and one decimal point are accepted. */
export function AmountField({
  value,
  onChangeText,
  error,
  hint,
  quickAmounts = [],
  label = 'Amount',
}: {
  value: string;
  onChangeText: (text: string) => void;
  error?: string | null;
  hint?: string;
  quickAmounts?: number[];
  label?: string;
}) {
  return (
    <View>
      <Field
        label={label}
        value={value}
        onChangeText={(text) => onChangeText(text.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))}
        error={error}
        hint={hint}
        placeholder="0"
        keyboardType="decimal-pad"
        maxLength={10}
        prefix="₹"
      />
      {quickAmounts.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -4, marginBottom: 14 }}>
          {quickAmounts.map((amount) => (
            <Chip key={amount} label={`₹${amount.toLocaleString('en-IN')}`} selected={value === String(amount)} onPress={() => onChangeText(String(amount))} />
          ))}
        </View>
      )}
    </View>
  );
}

export function Chip({ label, selected, onPress, accessibilityLabel }: { label: string; selected: boolean; onPress: () => void; accessibilityLabel?: string }) {
  return (
    <PressableScale
      haptic="selection"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: 13,
        borderWidth: 1.5,
        borderColor: selected ? palette.blue : palette.line,
        backgroundColor: selected ? '#EAF1FF' : '#fff',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: '700', color: selected ? palette.blue : palette.ink }}>{label}</Text>
    </PressableScale>
  );
}

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; label: string }[];
  value: T | null;
  onChange: (id: T) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
      {options.map((option) => (
        <Chip key={option.id} label={option.label} selected={value === option.id} onPress={() => onChange(option.id)} />
      ))}
    </View>
  );
}

export interface InfoRow {
  label: string;
  value: string;
  strong?: boolean;
}

export function InfoRows({ rows }: { rows: InfoRow[] }) {
  return (
    <View>
      {rows.map((row, index) => (
        <View
          key={`${row.label}-${index}`}
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            gap: 16,
            paddingVertical: 10,
            borderTopWidth: index === 0 ? 0 : 1,
            borderTopColor: palette.line,
          }}
        >
          <Text style={{ color: palette.muted, fontSize: 12, flexShrink: 0 }}>{row.label}</Text>
          <Text selectable style={{ fontSize: row.strong ? 15 : 12, fontWeight: row.strong ? '800' : '600', textAlign: 'right', flex: 1 }}>
            {row.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Notice({ tone, title, message }: { tone: 'success' | 'failed' | 'pending' | 'info'; title?: string; message: string }) {
  const colors = tones[tone];
  const Icon = tone === 'failed' ? TriangleAlert : tone === 'success' ? CircleCheck : tone === 'pending' ? Clock : Info;
  return (
    <View
      accessibilityRole="alert"
      style={{ flexDirection: 'row', gap: 10, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 14 }}
    >
      <Icon size={18} color={colors.color} />
      <View style={{ flex: 1 }}>
        {title ? <Text style={{ fontWeight: '700', fontSize: 13, color: colors.color, marginBottom: 2 }}>{title}</Text> : null}
        <Text style={{ fontSize: 12, lineHeight: 18, color: palette.ink }}>{message}</Text>
      </View>
    </View>
  );
}

export function StatusPill({ status }: { status: 'success' | 'pending' | 'failed' }) {
  const colors = tones[status];
  const label = status === 'success' ? 'Success' : status === 'pending' ? 'Pending' : 'Failed';
  return (
    <View style={{ backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}>
      <Text style={{ color: colors.color, fontSize: 10, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/** Bottom sheet on phones, centred dialog on wide screens. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 760;
  return (
    <Modal visible={visible} transparent animationType={Platform.OS === 'web' ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(10,26,40,0.55)', justifyContent: wide ? 'center' : 'flex-end', alignItems: 'center', padding: wide ? 24 : 0 }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        <View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: wide ? 520 : undefined,
            maxHeight: height * (wide ? 0.86 : 0.9),
            backgroundColor: '#fff',
            borderRadius: wide ? 26 : 0,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            paddingTop: 18,
            paddingHorizontal: 20,
            paddingBottom: Math.max(insets.bottom, 18),
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 12 }}>
            <Text accessibilityRole="header" style={{ flex: 1, fontSize: 18, fontWeight: '800', letterSpacing: -0.4 }}>
              {title}
            </Text>
            <PressableScale
              accessibilityLabel={`Close ${title}`}
              onPress={onClose}
              style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center' }}
            >
              <X size={18} color={palette.ink} />
            </PressableScale>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flexGrow: 0 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/**
 * The confirmation step before any money movement. In demo builds it also offers a
 * "simulate a failure" option so reviewers can see the failure state.
 */
export function ConfirmSheet({
  visible,
  title,
  rows,
  note,
  confirmLabel,
  loading,
  error,
  simulateFailure,
  onToggleSimulateFailure,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  rows: InfoRow[];
  note?: string;
  confirmLabel: string;
  loading: boolean;
  error?: string | null;
  simulateFailure?: boolean;
  onToggleSimulateFailure?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={loading ? () => {} : onCancel} title={title}>
      <View style={{ backgroundColor: palette.canvas, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 4, marginBottom: 14 }}>
        <InfoRows rows={rows} />
      </View>
      {note ? <Text style={{ color: palette.muted, fontSize: 12, lineHeight: 18, marginBottom: 14 }}>{note}</Text> : null}
      {error ? <Notice tone="failed" message={error} /> : null}
      {IS_PAYMENTS_DEMO && onToggleSimulateFailure ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!simulateFailure }}
          accessibilityLabel="Simulate a failure (demo only)"
          onPress={onToggleSimulateFailure}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, marginBottom: 10 }}
        >
          {simulateFailure ? <CheckSquare size={20} color="#9A5B00" /> : <Square size={20} color="#9A5B00" />}
          <Text style={{ fontSize: 12, color: '#7A4A00', flex: 1 }}>Simulate a failure (demo only)</Text>
        </Pressable>
      ) : null}
      <View style={{ gap: 10 }}>
        <ActionButton label={confirmLabel} onPress={onConfirm} loading={loading} />
        <QuietButton label="Cancel" onPress={onCancel} disabled={loading} />
      </View>
    </Sheet>
  );
}

/** Success, failure or pending result with a receipt-style summary. */
export function ResultPanel({
  status,
  title,
  message,
  rows = [],
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
}: {
  status: 'success' | 'failed' | 'pending';
  title: string;
  message: string;
  rows?: InfoRow[];
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const colors = tones[status];
  const Icon = status === 'success' ? CircleCheck : status === 'failed' ? CircleX : Clock;
  return (
    <View>
      <Card style={{ alignItems: 'center', paddingVertical: 26 }}>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
          <Icon size={40} color={colors.color} strokeWidth={1.8} />
        </View>
        <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', letterSpacing: -0.5, textAlign: 'center' }}>
          {title}
        </Text>
        <Text style={{ color: palette.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 6 }}>{message}</Text>
      </Card>
      {rows.length > 0 && (
        <Card style={{ paddingVertical: 6 }}>
          <InfoRows rows={rows} />
        </Card>
      )}
      <View style={{ gap: 10 }}>
        <ActionButton label={primaryLabel} onPress={onPrimary} />
        {secondaryLabel && onSecondary ? <ActionButton label={secondaryLabel} onPress={onSecondary} secondary /> : null}
      </View>
    </View>
  );
}

/** A field that opens a searchable list (billers, operators). */
export function PickerField({
  label,
  value,
  options,
  onSelect,
  error,
  placeholder,
}: {
  label: string;
  value: string;
  options: string[];
  onSelect: (value: string) => void;
  error?: string | null;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = options.filter((option) => option.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', marginBottom: 7 }}>{label}</Text>
      <PressableScale
        accessibilityLabel={`${label}: ${value || 'not selected'}`}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        style={{
          minHeight: 52,
          borderRadius: 15,
          borderWidth: 1.5,
          borderColor: error ? tones.failed.color : palette.line,
          backgroundColor: '#fff',
          paddingHorizontal: 14,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Text style={{ flex: 1, fontSize: 15, color: value ? palette.ink : '#98A8B7' }}>{value || placeholder || `Select ${label.toLowerCase()}`}</Text>
        <ChevronDown size={18} color={palette.muted} />
      </PressableScale>
      {error ? <Text style={{ color: tones.failed.color, fontSize: 11, marginTop: 6 }}>{error}</Text> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: palette.line, borderRadius: 14, paddingHorizontal: 12, marginBottom: 10 }}>
          <Search size={16} color={palette.muted} />
          <TextInput
            accessibilityLabel={`Search ${label.toLowerCase()}`}
            value={query}
            onChangeText={setQuery}
            placeholder="Search"
            placeholderTextColor="#98A8B7"
            autoCorrect={false}
            style={{ flex: 1, minHeight: 44, fontSize: 14, color: palette.ink }}
          />
        </View>
        {filtered.length === 0 ? (
          <Text style={{ color: palette.muted, fontSize: 13, paddingVertical: 18, textAlign: 'center' }}>No matches. Try another name.</Text>
        ) : (
          filtered.map((option) => (
            <PressableScale
              key={option}
              haptic="selection"
              accessibilityState={{ selected: option === value }}
              onPress={() => {
                onSelect(option);
                setOpen(false);
              }}
              style={{
                minHeight: 50,
                justifyContent: 'center',
                paddingHorizontal: 12,
                borderRadius: 12,
                backgroundColor: option === value ? '#EAF1FF' : 'transparent',
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: option === value ? '700' : '400', color: option === value ? palette.blue : palette.ink }}>{option}</Text>
            </PressableScale>
          ))
        )}
      </Sheet>
    </View>
  );
}
