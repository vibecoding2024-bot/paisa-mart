import { useState } from 'react';
import { View, Text, TextInput, Pressable } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { operations } from '@/lib/admin-operations-api';
import { useAdminStore, type Lead } from '@/lib/admin-store';
import {
  FIXED_PAYOUT_PRODUCTS, PAYOUT_BASE_LABEL, calculatePayout, formatBps, formatPaise, isInsuranceProduct, isPayoutProduct,
  normalizePayeePhone, parsePercent, parseRupees, phoneKey, validatePayoutConfig,
  type FixedPayoutProduct, type PayoutCalculation, type PayoutCalculationInput, type PayoutConfig, type PayoutProduct, type VehicleCondition,
} from '@/lib/payout-rules';
import { formatInr, formatInrPaise } from '@/lib/format-inr';

const AMOUNT =/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const SIGNED_AMOUNT = /^-?(0|[1-9]\d{0,11})(\.\d{1,2})?$/;

const Button = ({ text, onPress, disabled = false }: { text: string; onPress: () => void; disabled?: boolean }) => (
  <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} className="bg-slate-700 rounded-lg p-3 my-1">
    <Text className={disabled ? 'text-slate-500' : 'text-orange-400'}>{text}</Text>
  </Pressable>
);
const Field = ({ label, value, onChange, placeholder, editable = true, keyboardType = 'decimal-pad' }: {
  label: string; value: string; onChange: (s: string) => void; placeholder?: string; editable?: boolean;
  keyboardType?: 'decimal-pad' | 'phone-pad' | 'number-pad' | 'numbers-and-punctuation';
}) => (
  <View className="my-2">
    <Text className="text-slate-400 mb-1">{label}</Text>
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      editable={editable}
      placeholder={placeholder}
      placeholderTextColor="#64748B"
      keyboardType={keyboardType}
      className={editable ? 'bg-slate-700 text-white rounded-lg p-3' : 'bg-slate-800 text-slate-400 rounded-lg p-3'}
    />
  </View>
);
const ErrorText = ({ message }: { message: string }) => <Text accessibilityRole="alert" className="text-red-400">{message}</Text>;
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Check the values entered');

export const PRODUCT_LABEL: Record<PayoutProduct, string> = {
  'home-loans': 'Home Loan', 'business-loans': 'Business Loan', 'personal-loans': 'Personal Loan', 'vehicle-loans': 'Vehicle Loan',
  'insta-loans': 'Insta Loan', 'bank-accounts': 'Bank Account', 'credit-cards': 'Credit Card',
  'health-insurance': 'Health Insurance', 'motor-insurance': 'Motor Insurance', 'life-insurance': 'Life Insurance',
};
const MILESTONE_LABEL: Record<PayoutProduct, string> = {
  'home-loans': 'Disbursed', 'business-loans': 'Disbursed', 'personal-loans': 'Disbursed', 'vehicle-loans': 'Disbursed',
  'insta-loans': 'Disbursed', 'bank-accounts': 'Account Activation', 'credit-cards': 'Card Activation',
  'health-insurance': 'Policy Issued', 'motor-insurance': 'Policy Issued', 'life-insurance': 'Policy Issued',
};

type PayoutConfigResponse = { rules: PayoutConfig; version: number; updatedBy: string | null; updatedAt: string | null; isDefault: boolean };
const PAYOUT_CONFIG_KEY = ['admin-payout-config'] as const;
/** Current payout rates (shared cache for the payout editor preview and the Settings → Config panel). */
export function usePayoutConfig(enabled: boolean) {
  return useQuery({
    queryKey: PAYOUT_CONFIG_KEY,
    queryFn: async (): Promise<PayoutConfigResponse> => (await operations('/payout-config')).data,
    enabled,
    retry: false,
    staleTime: 60000,
  });
}

function rateLine(calculation: PayoutCalculation | null | undefined): string | null {
  if (!calculation || calculation.customerBps === null) return null;
  if (calculation.method === 'vehicle') return 'Partner rate ' + formatBps(calculation.customerBps) + '% of the disbursed amount (' + calculation.vehicleCondition + ')';
  if (calculation.method === 'life-commission')
    return 'Partner share ' + formatBps(calculation.customerBps) + '% of commission received (share ' + formatBps(calculation.totalBps ?? 0) + '% − deduction ' + formatBps(calculation.deductBps ?? 0) + '%)';
  return 'Customer rate ' + formatBps(calculation.customerBps) + '% (total ' + formatBps(calculation.totalBps ?? 0) + '% − Paisa-Mart deduction ' + formatBps(calculation.deductBps ?? 0) + '%)';
}

/** Payout editor for all 10 payout products. Rule-based products send inputs; the server recomputes the amounts. */
export function PayoutEntry({ lead }: { lead: Lead }) {
  const role = useAdminStore(s => s.currentAdmin?.role);
  const actorId = useAdminStore(s => s.currentAdmin?.id);
  const refresh = useAdminStore(s => s.refresh);
  const product = lead.productType;
  const staff = !!role && role !== 'viewer' && isPayoutProduct(product);
  const config = usePayoutConfig(staff);
  const saved = lead.payout?.calculation?.inputs;
  const recorded = lead.extraDetails?.['Vehicle Condition'];
  const recordedCondition: VehicleCondition | '' = recorded === 'New Vehicle' || recorded === 'Used Vehicle' ? recorded : '';
  const [base, setBase] = useState<string>(saved?.baseAmount ?? '');
  const [rate, setRate] = useState<string>(saved?.totalRatePercent ?? '');
  const [condition, setCondition] = useState<VehicleCondition | ''>(recordedCondition || saved?.vehicleCondition || '');
  const [commission, setCommission] = useState<string>(saved?.commissionReceived ?? '');
  const [payee, setPayee] = useState<string>(lead.payout?.payeePhone ?? '');
  const [customer, setCustomer] = useState<string>(lead.payout?.customerAmount ?? '');
  const [paisamart, setPaisamart] = useState<string>(lead.payout?.paisamartAmount ?? '');
  const [edited, setEdited] = useState<boolean>(false);
  const change = (set: (value: string) => void) => (value: string) => { set(value); setEdited(true); };
  const manual = product === 'credit-cards';
  const insurance = isInsuranceProduct(product);
  const inputs: PayoutCalculationInput = product === 'life-insurance'
    ? { commissionReceived: commission }
    : { baseAmount: base, ...(rate ? { totalRatePercent: rate } : {}), ...(product === 'vehicle-loans' && condition ? { vehicleCondition: condition } : {}) };
  const mutation = useMutation({
    mutationFn: async (action: 'save' | 'approve') => {
      const path = '/applications/' + encodeURIComponent(lead.id) + '/payout';
      const current = { version: lead.version ?? 0, homeVersion: lead.homeVersion };
      if (action === 'approve') await operations(path + '/approve', current, 'POST');
      else
        await operations(path, {
          ...current,
          ...(manual ? { customerAmount: customer, paisamartAmount: paisamart } : { calculation: inputs }),
          ...(payee.trim() ? { payeePhone: payee.trim() } : {}),
        }, 'PUT');
      if (!(await refresh())) throw new Error('Saved, but refresh failed. Refresh applications before continuing.');
    },
    retry: false,
  });
  if (!staff || !isPayoutProduct(product)) return null;
  const editor = role === 'admin' || role === 'ops';
  const approver = role === 'executive' || role === 'manager';
  let preview: PayoutCalculation | null = null;
  let previewError = '';
  if (!manual && config.data && (base || commission)) {
    try { preview = calculatePayout(product, inputs, config.data.rules); } catch (error) { previewError = errorMessage(error); }
  }
  const payeeKey = normalizePayeePhone(payee);
  const payeeError = insurance && !payee.trim() ? 'Insurance payouts go only to the referring partner: enter their mobile number.'
    : payee.trim() && !payeeKey ? 'Enter a valid 10-digit mobile number.'
    : insurance && payeeKey === phoneKey(lead.mobile) ? "The partner's number must differ from the policyholder's." : '';
  const valid = !payeeError && (manual ? [customer, paisamart].every(v => AMOUNT.test(v)) : !!preview);
  const shownRate = rateLine(lead.payout?.calculation);
  return <View className="my-3 border border-slate-600 rounded-xl p-3">
    <Text className="text-white font-semibold">Eligible payout · {PRODUCT_LABEL[product]}</Text>
    {!lead.payoutEligible && <Text className="text-slate-400">Available after {MILESTONE_LABEL[product]}.</Text>}
    {editor && lead.payoutEligible ? <>
      {manual ? <>
        <Field label="Customer Eligible Payout (₹)" value={customer} onChange={change(setCustomer)} />
        <Field label="Paisamart Eligible Payout (₹)" value={paisamart} onChange={change(setPaisamart)} />
        <Text className="text-slate-400">Credit Card payouts are entered manually.</Text>
      </> : <>
        {product === 'vehicle-loans' && <>
          <Text className="text-slate-400 mt-2 mb-1">Vehicle condition{recordedCondition ? ' (from the application)' : ''}</Text>
          <View className="flex-row gap-2">{(['New Vehicle', 'Used Vehicle'] as const).map(option => <Pressable
            key={option} accessibilityRole="radio" accessibilityState={{ selected: condition === option, disabled: !!recordedCondition }}
            disabled={!!recordedCondition} onPress={() => { setCondition(option); setEdited(true); }}
            className={'flex-1 rounded-lg p-3 border ' + (condition === option ? 'border-orange-500 bg-slate-700' : 'border-slate-600')}>
            <Text className={condition === option ? 'text-orange-400' : 'text-slate-300'}>{option}</Text>
          </Pressable>)}</View>
        </>}
        {product === 'life-insurance'
          ? <Field label="Commission received from the insurer (₹)" value={commission} onChange={change(setCommission)} />
          : <Field label={PAYOUT_BASE_LABEL[product]} value={base} onChange={change(setBase)} />}
        {(product === 'insta-loans' || product === 'health-insurance' || product === 'motor-insurance') && <Field
          label={'Total commission rate (%)' + (product === 'motor-insurance' ? '' : ' — optional')}
          placeholder={config.data && product !== 'motor-insurance' ? formatBps((product === 'insta-loans' ? config.data.rules.insta : config.data.rules.health).totalBps) + ' (configured)' : undefined}
          value={rate} onChange={change(setRate)} />}
      </>}
      <Field label={insurance ? 'Referring partner mobile (required)' : 'Partner mobile (optional — default: applicant)'} value={payee} onChange={change(setPayee)} keyboardType="phone-pad" />
      {payeeError ? <Text className="text-amber-400">{payeeError}</Text> : null}
      {preview && <View className="bg-slate-900 rounded-lg p-3 my-2">
        <Text className="text-slate-300">Preview — {insurance ? 'partner' : 'customer'} payout {formatInrPaise(preview.customerPaise)} · Paisa-Mart deduction {formatInrPaise(preview.paisamartPaise)}</Text>
        {rateLine(preview) ? <Text className="text-slate-400">{rateLine(preview)}</Text> : null}
        {preview.fixedPayoutPaise !== null ? <Text className="text-slate-400">Fixed Paisa-Mart payout {formatInrPaise(preview.fixedPayoutPaise)}</Text> : null}
      </View>}
      {previewError ? <Text className="text-amber-400">{previewError}</Text> : null}
      {config.isError ? <ErrorText message={'Payout rates could not be loaded: ' + config.error.message} /> : null}
      <Text className="text-slate-400">The server recalculates the amounts from the saved rates. Saving resets both approvals.</Text>
      <Button text="Save payout" disabled={mutation.isPending || !valid} onPress={() => mutation.mutate('save')} />
    </> : null}
    {lead.payout && <>
      <Text className="text-slate-300">{insurance ? 'Partner' : 'Customer Eligible'} Payout: {formatInr(lead.payout.customerAmount)}</Text>
      <Text className="text-slate-300">Paisamart Eligible Payout: {formatInr(lead.payout.paisamartAmount)}</Text>
      {shownRate ? <Text className="text-slate-400">{shownRate}</Text> : null}
      <Text className="text-slate-400">Paid to: {lead.payout.payeePhone ? 'partner ' + lead.payout.payeePhone : 'applicant'}</Text>
      {(['executive', 'manager'] as const).map(r => <Text key={r} className="text-slate-300">{r === 'executive' ? 'Executive' : 'Manager'}: {lead.payout?.approvals[r] ? 'Approved by ' + lead.payout.approvals[r]!.email : 'Approval pending'}</Text>)}
      <Text className="text-slate-400">Only the payee's amount is shared after both approvals. Paisamart's amount stays internal.</Text>
      {approver && <Button text={'Approve as ' + role} disabled={mutation.isPending || !lead.payoutEligible || edited || lead.payout.editedBy === actorId || !!lead.payout.approvals[role]} onPress={() => mutation.mutate('approve')} />}
    </>}
    {mutation.isError && <ErrorText message={mutation.error.message} />}
    {lead.finance && <FinancePanel lead={lead} />}
  </View>;
}

function FinanceRow({ label, value, tag, note, editor, pending, signed = false, resetText, onSave }: {
  label: string; value: string; tag?: string; note?: string | null; editor: boolean; pending: boolean; signed?: boolean;
  resetText?: string; onSave: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState<string>('');
  const valid = signed ? SIGNED_AMOUNT.test(draft) && draft !== '-0' : AMOUNT.test(draft);
  return <View className="my-2">
    <Text className="text-slate-300">{label}: <Text className="text-white">{value}</Text>{tag ? <Text className="text-slate-500"> · {tag}</Text> : null}</Text>
    {note ? <Text className="text-slate-500 text-xs">{note}</Text> : null}
    {editor && <View className="flex-row items-center gap-2 mt-1">
      <TextInput accessibilityLabel={label + ' (₹)'} value={draft} onChangeText={setDraft} keyboardType={signed ? 'numbers-and-punctuation' : 'decimal-pad'}
        placeholder="New amount" placeholderTextColor="#64748B" className="flex-1 bg-slate-700 text-white rounded-lg p-2" />
      <Pressable accessibilityRole="button" disabled={pending || !valid} onPress={() => { onSave(draft); setDraft(''); }} className="bg-slate-700 rounded-lg px-3 py-2">
        <Text className={pending || !valid ? 'text-slate-500' : 'text-orange-400'}>Save</Text>
      </Pressable>
      {resetText ? <Pressable accessibilityRole="button" disabled={pending} onPress={() => onSave(null)} className="bg-slate-700 rounded-lg px-3 py-2">
        <Text className={pending ? 'text-slate-500' : 'text-orange-400'}>{resetText}</Text>
      </Pressable> : null}
    </View>}
  </View>;
}

/** Commission received, Paisa-Mart revenue, TDS and net payable. Auto-filled, admin-editable, no dual approval. */
export function FinancePanel({ lead }: { lead: Lead }) {
  const role = useAdminStore(s => s.currentAdmin?.role);
  const refresh = useAdminStore(s => s.refresh);
  const mutation = useMutation({
    mutationFn: async (change: Record<string, string | null>) => {
      await operations('/applications/' + encodeURIComponent(lead.id) + '/finance', { version: lead.version ?? 0, ...change }, 'PUT');
      if (!(await refresh())) throw new Error('Saved, but refresh failed. Refresh applications before continuing.');
    },
    retry: false,
  });
  const f = lead.finance;
  if (!f) return null;
  const editor = role === 'admin' || role === 'ops';
  const pending = mutation.isPending;
  const show = (value: string | null) => (value === null ? 'Not entered' : formatInr(value));
  const tdsNote = f.tds.value === null ? 'Calculated once the payout is saved.'
    : (f.tds.bound ? 'Fixed at final approval' : 'Preview — the binding TDS is fixed at final approval')
      + ' · ' + f.tds.rate + '% (' + (f.tds.panStatus === 'on_file' ? 'PAN on file' : 'no PAN on file') + ') · FY ' + f.tds.fy
      + ' · no TDS until the payee\'s FY total passes ₹20,000 (configurable)';
  return <View className="mt-3 border-t border-slate-600 pt-3">
    <Text className="text-white font-semibold">Finance (internal — not shown to customers)</Text>
    <FinanceRow label="Commission received" value={show(f.commissionReceived)} editor={editor} pending={pending} resetText="Clear"
      note={f.commissionReceived === null && f.commissionSuggested ? 'Rule suggests ' + formatInr(f.commissionSuggested) + ' — enter what was actually received.' : null}
      onSave={value => mutation.mutate({ commissionReceived: value })} />
    <FinanceRow label="Paisa-Mart revenue" value={show(f.paisamartRevenue.value)} tag={f.paisamartRevenue.value === null ? undefined : f.paisamartRevenue.manual ? 'Manual' : 'Auto: commission − partner payout'}
      editor={editor} pending={pending} signed resetText={f.paisamartRevenue.manual ? 'Use auto' : undefined} onSave={value => mutation.mutate({ paisamartRevenue: value })} />
    <FinanceRow label="TDS" value={show(f.tds.value)} tag={f.tds.value === null ? undefined : f.tds.manual ? 'Manual' : 'Auto'} note={tdsNote}
      editor={editor && f.tds.value !== null} pending={pending} resetText={f.tds.manual ? 'Use auto' : undefined} onSave={value => mutation.mutate({ tdsAmount: value })} />
    <FinanceRow label="Net payable" value={show(f.netPayable.value)} tag={f.netPayable.value === null ? undefined : f.netPayable.manual ? 'Manual' : 'Auto: payout − TDS'}
      editor={editor && lead.payout !== undefined && lead.payout !== null} pending={pending} resetText={f.netPayable.manual ? 'Use auto' : undefined} onSave={value => mutation.mutate({ netPayable: value })} />
    {mutation.isError && <ErrorText message={mutation.error.message} />}
  </View>;
}

type ConfigForm = Record<string, string>;
const FIXED_LABEL: Record<FixedPayoutProduct, string> = { 'bank-accounts': 'Bank Account', 'home-loans': 'Home Loan', 'personal-loans': 'Personal Loan', 'business-loans': 'Business Loan' };
function toForm(r: PayoutConfig): ConfigForm {
  const form: ConfigForm = {
    'insta.total': formatBps(r.insta.totalBps), 'insta.deduct': formatBps(r.insta.deductBps),
    'health.total': formatBps(r.health.totalBps), 'health.deduct': formatBps(r.health.deductBps),
    'vehicle.new': formatBps(r.vehicle.newBps), 'vehicle.used': formatBps(r.vehicle.usedBps),
    'life.share': formatBps(r.life.partnerShareBps), 'life.deduct': formatBps(r.life.deductBps),
    'tds.rate': formatBps(r.tds.rateBps), 'tds.noPan': formatBps(r.tds.noPanRateBps), 'tds.threshold': formatPaise(r.tds.thresholdPaise),
    'referral.bonus': formatPaise(r.referral.bonusPaise), 'referral.cap': String(r.referral.yearlyCap),
  };
  for (const p of FIXED_PAYOUT_PRODUCTS) form['fixed.' + p] = formatPaise(r.fixedPayoutPaise[p]);
  r.motorSlabs.forEach((slab, i) => {
    form['motor.' + i + '.upTo'] = slab.upToBps === null ? '' : formatBps(slab.upToBps);
    form['motor.' + i + '.deduct'] = formatBps(slab.deductBps);
  });
  return form;
}
function fromForm(form: ConfigForm, slabs: number): PayoutConfig {
  const pct = (key: string, label: string) => parsePercent(form[key] ?? '', label);
  const rupees = (key: string, label: string) => parseRupees(form[key] ?? '', label);
  const fixed = {} as Record<FixedPayoutProduct, number>;
  for (const p of FIXED_PAYOUT_PRODUCTS) fixed[p] = rupees('fixed.' + p, FIXED_LABEL[p] + ' payout');
  const cap = form['referral.cap'] ?? '';
  if (!/^\d{1,6}$/.test(cap)) throw new Error('Referral yearly cap: enter a whole number');
  return validatePayoutConfig({
    fixedPayoutPaise: fixed,
    insta: { totalBps: pct('insta.total', 'Insta total rate'), deductBps: pct('insta.deduct', 'Insta deduction') },
    vehicle: { newBps: pct('vehicle.new', 'New Vehicle rate'), usedBps: pct('vehicle.used', 'Used Vehicle rate') },
    motorSlabs: Array.from({ length: slabs }, (_, i) => ({
      upToBps: i === slabs - 1 ? null : pct('motor.' + i + '.upTo', 'Motor slab ' + (i + 1) + ' limit'),
      deductBps: pct('motor.' + i + '.deduct', 'Motor slab ' + (i + 1) + ' deduction'),
    })),
    health: { totalBps: pct('health.total', 'Health total rate'), deductBps: pct('health.deduct', 'Health deduction') },
    life: { partnerShareBps: pct('life.share', 'Life partner share'), deductBps: pct('life.deduct', 'Life deduction') },
    tds: { rateBps: pct('tds.rate', 'TDS rate'), noPanRateBps: pct('tds.noPan', 'No-PAN TDS rate'), thresholdPaise: rupees('tds.threshold', 'TDS threshold') },
    referral: { bonusPaise: rupees('referral.bonus', 'Referral bonus'), yearlyCap: Number(cap) },
  });
}

function PayoutConfigForm({ data, editable }: { data: PayoutConfigResponse; editable: boolean }) {
  const client = useQueryClient();
  const [form, setForm] = useState<ConfigForm>(() => toForm(data.rules));
  const [formError, setFormError] = useState<string>('');
  const slabs = data.rules.motorSlabs.length;
  const mutation = useMutation({
    mutationFn: (rules: PayoutConfig) => operations('/payout-config', { version: data.version, rules }, 'PUT'),
    onSuccess: () => client.invalidateQueries({ queryKey: PAYOUT_CONFIG_KEY }),
    retry: false,
  });
  const field = (key: string, label: string) => <Field key={key} label={label} value={form[key] ?? ''} editable={editable && !mutation.isPending}
    onChange={value => setForm(current => ({ ...current, [key]: value }))} keyboardType={key === 'referral.cap' ? 'number-pad' : 'decimal-pad'} />;
  const save = () => {
    setFormError('');
    try { mutation.mutate(fromForm(form, slabs)); } catch (error) { setFormError(errorMessage(error)); }
  };
  return <View>
    <Text className="text-slate-400 mb-2">{data.isDefault ? 'Default rates (not yet saved).' : 'Version ' + data.version + ' · saved by ' + (data.updatedBy ?? '—') + (data.updatedAt ? ' · ' + new Date(data.updatedAt).toLocaleString() : '')}</Text>
    <Text className="text-slate-400 mb-2">Saved payouts keep the rates they were calculated with; re-save a payout to apply new rates.</Text>
    <Text className="text-white font-semibold mt-2">Fixed Paisa-Mart payouts</Text>
    {FIXED_PAYOUT_PRODUCTS.map(p => field('fixed.' + p, FIXED_LABEL[p] + ' (₹)'))}
    <Text className="text-white font-semibold mt-2">Insta Loan</Text>
    {field('insta.total', 'Total rate (%)')}{field('insta.deduct', 'Paisa-Mart deduction (%)')}
    <Text className="text-white font-semibold mt-2">Vehicle Loan (partner payout on the disbursed amount)</Text>
    {field('vehicle.new', 'New Vehicle (%)')}{field('vehicle.used', 'Used Vehicle (%)')}
    <Text className="text-white font-semibold mt-2">Motor Insurance deduction slabs</Text>
    {Array.from({ length: slabs }, (_, i) => <View key={i} className="flex-row gap-2">
      <View className="flex-1">{i === slabs - 1 ? <Field label={'Above the previous limit'} value="—" editable={false} onChange={() => undefined} /> : field('motor.' + i + '.upTo', 'Total rate up to (%)')}</View>
      <View className="flex-1">{field('motor.' + i + '.deduct', 'Deduct (%)')}</View>
    </View>)}
    <Text className="text-white font-semibold mt-2">Health Insurance</Text>
    {field('health.total', 'Total rate (%)')}{field('health.deduct', 'Paisa-Mart deduction (%)')}
    <Text className="text-white font-semibold mt-2">Life Insurance (of commission received)</Text>
    {field('life.share', 'Partner share (%)')}{field('life.deduct', 'Admin deduction (%)')}
    <Text className="text-white font-semibold mt-2">TDS</Text>
    {field('tds.rate', 'Rate with PAN on file (%)')}{field('tds.noPan', 'Rate without PAN (%)')}{field('tds.threshold', 'Financial-year threshold per payee (₹)')}
    <Text className="text-white font-semibold mt-2">Referral bonus</Text>
    {field('referral.bonus', 'Bonus per referral (₹)')}{field('referral.cap', 'Bonuses per referrer per financial year')}
    {editable ? <Button text={mutation.isPending ? 'Saving…' : 'Save payout rates'} disabled={mutation.isPending} onPress={save} />
      : <Text className="text-slate-400 mt-2">Only an administrator can change payout rates.</Text>}
    {formError ? <ErrorText message={formError} /> : null}
    {mutation.isError && <ErrorText message={mutation.error.message} />}
  </View>;
}

/** Settings → Config: admin-editable, versioned payout rates. Other staff see them read-only. */
export function PayoutConfigPanel() {
  const role = useAdminStore(s => s.currentAdmin?.role);
  const staff = !!role && role !== 'viewer';
  const config = usePayoutConfig(staff);
  return <View className="bg-slate-800 rounded-xl p-4 mb-4">
    <Text className="text-white text-lg font-bold mb-2">Payout rates</Text>
    {!staff ? <Text className="text-slate-400">Payout rates require authorized staff access.</Text>
      : config.isPending ? <Text className="text-slate-400">Loading payout rates…</Text>
      : config.isError ? <ErrorText message={config.error.message} />
      : <PayoutConfigForm key={config.data.version} data={config.data} editable={role === 'admin'} />}
  </View>;
}

type ReferralApproval = { actorId: string; email: string; at: string; revision: number };
type ReferralBonus = {
  id: string; referrerPhone: string; refereePhone: string; applicationId: string; fy: string; amount: string; version: number;
  editedBy: string | null; approvals: Partial<Record<'executive' | 'manager', ReferralApproval>>; status: 'approved' | 'pending'; tdsAmount: string | null; createdAt: string;
};
type ReferralOverview = { links: { refereePhone: string; referrerPhone: string; createdBy: string; createdAt: string }[]; bonuses: ReferralBonus[]; bonusAmount: string; yearlyCap: number };
const REFERRALS_KEY = ['admin-referrals'] as const;

/** Referral links (admin-entered) and ₹500 bonuses with Executive + Manager approval. */
export function ReferralPanel() {
  const role = useAdminStore(s => s.currentAdmin?.role);
  const actorId = useAdminStore(s => s.currentAdmin?.id);
  const client = useQueryClient();
  const staff = !!role && role !== 'viewer';
  const query = useQuery({
    queryKey: REFERRALS_KEY,
    queryFn: async (): Promise<ReferralOverview> => (await operations('/referrals')).data,
    enabled: staff,
    retry: false,
  });
  const [referee, setReferee] = useState<string>('');
  const [referrer, setReferrer] = useState<string>('');
  const [bonusReferee, setBonusReferee] = useState<string>('');
  const mutation = useMutation({
    mutationFn: ({ path, body }: { path: string; body: object }) => operations(path, body, 'POST'),
    onSuccess: () => client.invalidateQueries({ queryKey: REFERRALS_KEY }),
    retry: false,
  });
  if (!staff) return null;
  const editor = role === 'admin' || role === 'ops';
  const approver = role === 'executive' || role === 'manager';
  const pending = mutation.isPending;
  return <View className="bg-slate-800 rounded-xl p-4 my-3">
    <Text className="text-white text-lg font-bold">Referral bonus</Text>
    <Text className="text-slate-400 mb-2">
      {formatInr(query.data?.bonusAmount ?? '500.00')} to the referrer after the referee's first Disbursed loan or first Card Activation. Insurance does not qualify.
      Cap: {query.data?.yearlyCap ?? 50} per referrer per financial year. Counts toward the referrer's TDS total.
    </Text>
    {editor && <>
      <Text className="text-white font-semibold mt-2">Record a referral</Text>
      <Field label="Referee mobile (new customer)" value={referee} onChange={setReferee} keyboardType="phone-pad" />
      <Field label="Referrer mobile" value={referrer} onChange={setReferrer} keyboardType="phone-pad" />
      <Button text="Save referral link" disabled={pending || !normalizePayeePhone(referee) || !normalizePayeePhone(referrer)}
        onPress={() => mutation.mutate({ path: '/referrals/links', body: { refereePhone: referee.trim(), referrerPhone: referrer.trim() } })} />
      <Text className="text-white font-semibold mt-2">Create a bonus</Text>
      <Field label="Referee mobile" value={bonusReferee} onChange={setBonusReferee} keyboardType="phone-pad" />
      <Button text="Create referral bonus" disabled={pending || !normalizePayeePhone(bonusReferee)}
        onPress={() => mutation.mutate({ path: '/referrals/bonuses', body: { refereePhone: bonusReferee.trim() } })} />
    </>}
    {mutation.isError && <ErrorText message={mutation.error.message} />}
    {query.isError && <ErrorText message={query.error.message} />}
    {query.data?.bonuses.length === 0 && <Text className="text-slate-400 mt-2">No referral bonuses yet.</Text>}
    {query.data?.bonuses.map(bonus => <View key={bonus.id} className="border border-slate-600 rounded-lg p-3 mt-2">
      <Text className="text-white">{formatInr(bonus.amount)} · {bonus.status === 'approved' ? 'Approved' : 'Pending approval'} · FY {bonus.fy}</Text>
      <Text className="text-slate-300">Referrer {bonus.referrerPhone} · referee {bonus.refereePhone} · {bonus.applicationId}</Text>
      {bonus.tdsAmount !== null && <Text className="text-slate-400">TDS {formatInr(bonus.tdsAmount)}</Text>}
      {(['executive', 'manager'] as const).map(r => <Text key={r} className="text-slate-400">{r === 'executive' ? 'Executive' : 'Manager'}: {bonus.approvals[r] ? 'Approved by ' + bonus.approvals[r]!.email : 'Approval pending'}</Text>)}
      {approver && bonus.status === 'pending' && <Button text={'Approve as ' + role}
        disabled={pending || bonus.editedBy === actorId || !!bonus.approvals[role] || Object.values(bonus.approvals).some(a => a?.actorId === actorId)}
        onPress={() => mutation.mutate({ path: '/referrals/bonuses/' + encodeURIComponent(bonus.id) + '/approve', body: { version: bonus.version } })} />}
    </View>)}
    {!!query.data?.links.length && <>
      <Text className="text-white font-semibold mt-3">Recorded referrals</Text>
      {query.data.links.slice(0, 50).map(link => <Text key={link.refereePhone} className="text-slate-400">{link.refereePhone} ← referred by {link.referrerPhone}</Text>)}
    </>}
  </View>;
}
