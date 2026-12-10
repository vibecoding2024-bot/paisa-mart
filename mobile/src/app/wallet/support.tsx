import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { ChevronRight, Headphones } from 'lucide-react-native';
import { ActionButton, IconBadge, Typography as Text, palette } from '@/components/brand';
import PressableScale from '@/components/PressableScale';
import { Card, ChipGroup, ConfirmSheet, Field, FlowScreen, ResultPanel, SectionTitle, useGoBack } from '@/components/payments/ui';
import { errorMessage, formatDateTime } from '@/lib/payments-core';
import { SUPPORT_TOPICS, submitSupportRequest, type SupportTicket, type SupportTopic } from '@/lib/wallet-service';

const TOPIC_OPTIONS = SUPPORT_TOPICS.map((topic) => ({ id: topic, label: topic }));
const MESSAGE_MIN = 15;
const MESSAGE_MAX = 500;

export default function WalletSupportScreen() {
  const router = useRouter();
  const goBack = useGoBack('/wallet');
  const [topic, setTopic] = useState<SupportTopic | null>(null);
  const [reference, setReference] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<{ topic?: string | null; message?: string | null }>({});
  const [confirming, setConfirming] = useState(false);
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const submit = useMutation({
    mutationFn: submitSupportRequest,
    onSuccess: (created) => {
      setConfirming(false);
      setTicket(created);
    },
  });

  const review = () => {
    const length = message.trim().length;
    const next = {
      topic: topic ? null : 'Choose what the problem is about',
      message: length < MESSAGE_MIN ? `Describe the problem in at least ${MESSAGE_MIN} characters` : null,
    };
    setErrors(next);
    if (next.topic || next.message) return;
    submit.reset();
    setConfirming(true);
  };

  if (ticket) {
    return (
      <FlowScreen title="Contact Support" onBack={goBack}>
        <ResultPanel
          status="success"
          title="Request received"
          message="Our support team will contact you on your registered mobile number within one working day."
          rows={[
            { label: 'Request number', value: ticket.ticketId, strong: true },
            { label: 'Topic', value: topic ?? '' },
            { label: 'Raised on', value: formatDateTime(ticket.createdAt) },
          ]}
          primaryLabel="Back to Wallet"
          onPrimary={goBack}
        />
      </FlowScreen>
    );
  }

  return (
    <FlowScreen title="Contact Support" subtitle="Get help with a wallet payment" onBack={goBack}>
      <PressableScale
        onPress={() => router.push('/support')}
        accessibilityLabel="Call, WhatsApp or email us"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: '#fff',
          borderRadius: 22,
          borderWidth: 1,
          borderColor: palette.line,
          padding: 16,
          marginBottom: 16,
        }}
      >
        <IconBadge icon={Headphones} size={44} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '700' }}>Call, WhatsApp or email us</Text>
          <Text style={{ fontSize: 12, color: palette.muted, marginTop: 2 }}>Talk to the Paisa Mart team now</Text>
        </View>
        <ChevronRight size={18} color={palette.muted} />
      </PressableScale>

      <Card>
        <SectionTitle>Or send us a request</SectionTitle>
        <Text style={{ fontSize: 12, fontWeight: '700', marginBottom: 7 }}>What is it about?</Text>
        <ChipGroup
          options={TOPIC_OPTIONS}
          value={topic}
          onChange={(next) => {
            setTopic(next);
            setErrors((current) => ({ ...current, topic: null }));
          }}
        />
        {errors.topic ? <Text style={{ color: '#C2372F', fontSize: 11, marginTop: -6, marginBottom: 12 }}>{errors.topic}</Text> : null}
        <Field
          label="Transaction reference (optional)"
          value={reference}
          onChangeText={(text) => setReference(text.replace(/[^A-Za-z0-9-]/g, '').toUpperCase())}
          placeholder="From Recent Activity or your receipt"
          autoCapitalize="characters"
          maxLength={40}
        />
        <Field
          label="Describe the problem"
          value={message}
          onChangeText={(text) => {
            setMessage(text);
            setErrors((current) => ({ ...current, message: null }));
          }}
          error={errors.message}
          hint={`${message.trim().length}/${MESSAGE_MAX} characters. Never share your PIN, OTP or CVV.`}
          placeholder="What happened, and when?"
          autoCapitalize="sentences"
          maxLength={MESSAGE_MAX}
          multiline
        />
        <ActionButton label="Review request" onPress={review} />
      </Card>
      <ConfirmSheet
        visible={confirming}
        title="Send support request"
        rows={[
          { label: 'Topic', value: topic ?? '' },
          ...(reference ? [{ label: 'Reference', value: reference }] : []),
          { label: 'Message', value: message.trim().length > 90 ? `${message.trim().slice(0, 90)}…` : message.trim() },
        ]}
        confirmLabel="Send request"
        loading={submit.isPending}
        error={submit.isError ? errorMessage(submit.error) : null}
        onConfirm={() => topic && submit.mutate({ topic, reference: reference || undefined, message })}
        onCancel={() => setConfirming(false)}
      />
    </FlowScreen>
  );
}
