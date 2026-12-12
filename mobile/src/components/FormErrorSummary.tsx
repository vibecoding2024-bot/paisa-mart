import { useRef } from 'react';
import { Text, View, type ScrollView } from 'react-native';

/**
 * Scroll-to-first-error for long application forms. Put `topRef` on an empty View at the very top of the ScrollView
 * content and `fieldRef(key)` on a marker View just above each field (key = the field's key in the errors object).
 * Fields are measured on screen, so nesting inside cards or animated wrappers does not matter.
 */
export function useErrorScroll() {
  const scrollRef = useRef<ScrollView>(null);
  const topRef = useRef<View>(null);
  const fields = useRef<Record<string, View | null>>({});
  const fieldRef = (key: string) => (node: View | null) => {
    fields.current[key] = node;
  };
  const scrollToFirstError = (errors: Record<string, string | undefined>) => {
    const scroll = scrollRef.current;
    const top = topRef.current;
    if (!scroll) return;
    const keys = Object.keys(errors).filter(key => errors[key] && fields.current[key]);
    if (!keys.length || !top) {
      scroll.scrollTo({ y: 0, animated: true });
      return;
    }
    top.measureInWindow((_x, topY) => {
      let pending = keys.length;
      let first = Number.POSITIVE_INFINITY;
      for (const key of keys)
        fields.current[key]?.measureInWindow((_fx, y) => {
          first = Math.min(first, y - topY);
          pending -= 1;
          if (pending === 0) scroll.scrollTo({ y: Math.max(0, first - 24), animated: true });
        });
    });
  };
  return { scrollRef, topRef, fieldRef, scrollToFirstError };
}

/** Lists what still needs fixing, right next to the Submit button, so a blocked submit is never silent. */
export function FormErrorSummary({ errors }: { errors: Record<string, string | undefined> }) {
  const messages = Object.values(errors).filter((message): message is string => !!message);
  if (!messages.length) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginBottom: 10, padding: 12, borderRadius: 12, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' }}>
      <Text style={{ color: '#B91C1C', fontWeight: '700', marginBottom: 4 }}>
        {messages.length === 1 ? 'Please fix 1 field before submitting:' : 'Please fix ' + messages.length + ' fields before submitting:'}
      </Text>
      {messages.slice(0, 5).map((message, index) => (
        <Text key={index} style={{ color: '#B91C1C', lineHeight: 20 }}>• {message}</Text>
      ))}
      {messages.length > 5 ? <Text style={{ color: '#B91C1C', lineHeight: 20 }}>• and {messages.length - 5} more</Text> : null}
    </View>
  );
}
