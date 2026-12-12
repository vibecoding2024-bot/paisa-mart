import { test, expect } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
for (const key of ['DATABASE_URL','POSTGRES_URL','HOME_LOANS_DATABASE_URL','PERSONAL_LOANS_DATABASE_URL','BUSINESS_LOANS_DATABASE_URL','VEHICLE_LOANS_DATABASE_URL','LIFE_INSURANCE_DATABASE_URL','USER_DB']) delete process.env[key];
process.env.LEADS_DB = process.env.TXN_DB = join(mkdtempSync(join(tmpdir(), 'payout-finance-test-')), 'db.sqlite');
process.env.HOME_LOAN_ADMIN_TOKEN_SECRET = 'test-admin-secret';
process.env.AUTH_TOKEN_SECRET = 'test-customer-secret';
process.env.HOME_LOAN_ADMIN_PASSWORD = 'test-admin-password';
process.env.ADMIN_EMAIL = 'admin@paisamart.com';
const { adminRouter: app } = await import('./admin');
const { customerPayoutsRouter: customer } = await import('./customer-payouts');
const store = await import('../lib/admin-operations');
const { saveBusinessLoanLead } = await import('../lib/business-loan-lead-store');
const { saveHomeLoanLead } = await import('../lib/home-loan-lead-store');
const { savePersonalApplication } = await import('../lib/personal-loan-application-store');
const { saveVehicleLoanLead } = await import('../lib/vehicle-loan-lead-store');
const { saveServiceApplication } = await import('../lib/service-application-store');
const { saveLifeInsuranceLead } = await import('../lib/insurance-lead-store');
const { saveUserProfile } = await import('../lib/user-profile-store');
const { financialYear } = await import('../lib/payout-rules');

const SYNTHETIC_PAN = 'ABCDE1234F';
const tokens: Record<string, string> = {};
const json = (data: unknown) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
async function login(email: string, password: string) {
  const response = await app.request('/auth/login', { method: 'POST', ...json({ email, password }) });
  expect(response.status).toBe(200); return (await response.json()).token;
}
tokens.admin = await login('admin@paisamart.com', 'test-admin-password');
function req(path: string, role = 'admin', data?: object, method = 'POST') {
  return app.request('/operations' + path, { method: data ? method : 'GET', headers: { Authorization: 'Bearer ' + tokens[role], 'Content-Type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) });
}
for (const role of ['ops', 'viewer', 'executive', 'manager']) {
  expect((await req('/staff', 'admin', { name: role, email: role + '@example.test', password: 'test-staff-password', role })).status).toBe(200);
  tokens[role] = await login(role + '@example.test', 'test-staff-password');
}
const applicant = '9000000000';
const partner = '9100000001';
function customerToken(phone: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: '+91' + phone, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  return header + '.' + payload + '.' + createHmac('sha256', process.env.AUTH_TOKEN_SECRET!).update(header + '.' + payload).digest('base64url');
}
async function visible(phone: string) {
  const response = await customer.request('/', { headers: { Authorization: 'Bearer ' + customerToken(phone) } });
  expect(response.status).toBe(200); return (await response.json()).data as any[];
}
async function row(id: string, role = 'admin') { return (await (await req('/applications?search=' + id, role)).json()).data.find((r: any) => r.id === id); }
const common = { fullName: 'Finance Customer', cibil: '750', dateOfBirth: '01/01/1990', city: 'Hyderabad', state: 'Telangana', monthlyIncome: '50000', loanAmountRequired: '100000', existingEmi: '0' };
async function create(product: string, phone = applicant, condition: 'New Vehicle' | 'Used Vehicle' = 'New Vehicle') {
  const c = { ...common, phoneNumber: phone };
  if (product === 'home-loans') return 'HL-' + (await saveHomeLoanLead({ ...c, loanType: 'House Purchase' } as any)).id;
  if (product === 'personal-loans') return 'PL-' + (await savePersonalApplication({ ...c, companyName: 'Test', employmentType: 'Private' } as any, crypto.randomUUID())).id;
  if (product === 'vehicle-loans') return 'VL-' + (await saveVehicleLoanLead({ ...c, occupation: 'Salaried', vehicleType: 'Car', vehicleCondition: condition } as any)).id;
  if (product === 'business-loans') return 'BL-' + (await saveBusinessLoanLead({ ...c, businessType: 'Retail', loanPurpose: 'Expansion' } as any)).id;
  if (product === 'life-insurance') return 'LI-' + (await saveLifeInsuranceLead({ phoneNumber: phone, fullName: 'Life Buyer', selectedLifeInsurer: 'Test Life', policyType: 'Term', premiumSlab: '100000', premiumOtherAmount: '' })).id;
  return (await saveServiceApplication(product as any, { ...c, provider: 'Test provider', productName: 'Test product' }, crypto.randomUUID())).referenceNumber;
}
const MILESTONE: Record<string, string> = { 'bank-accounts': 'approved', 'credit-cards': 'approved', 'health-insurance': 'approved', 'motor-insurance': 'approved', 'life-insurance': 'approved' };
async function stage(id: string, product: string) {
  const r = await row(id);
  const value = MILESTONE[product] ?? 'disbursed';
  if (id.startsWith('HL-')) return app.request('/home-loans/' + id.slice(3), { method: 'PATCH', headers: { Authorization: 'Bearer ' + tokens.admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ version: r.homeVersion, stage: value, loanAmountRequired: '100000', note: 'Test stage' }) });
  const evidence = value === 'approved' && product !== 'business-loans' ? { provider: 'Test provider', providerDecision: 'approved', providerEvidence: 'Milestone reference' }
    : product === 'insta-loans' ? { provider: 'Test provider', providerDecision: 'disbursed', providerEvidence: 'Disbursal reference' } : {};
  return req('/applications/' + id, 'admin', { version: r.version, stage: value, ...evidence }, 'PATCH');
}
async function ready(product: string, phone = applicant, condition?: 'New Vehicle' | 'Used Vehicle') {
  const id = await create(product, phone, condition);
  expect((await stage(id, product)).status).toBe(200);
  return id;
}
async function savePayout(id: string, body: object, role = 'ops') {
  const r = await row(id);
  return req('/applications/' + id + '/payout', role, { version: r.version, homeVersion: r.homeVersion, ...body }, 'PUT');
}
async function approve(id: string, role: string) { const r = await row(id); return req('/applications/' + id + '/payout/approve', role, { version: r.version, homeVersion: r.homeVersion }); }
async function approveBoth(id: string) { expect((await approve(id, 'executive')).status).toBe(200); expect((await approve(id, 'manager')).status).toBe(200); }
async function finance(id: string, body: object, role = 'ops') { const r = await row(id); return req('/applications/' + id + '/finance', role, { version: r.version, ...body }, 'PUT'); }
const ledger = (payee: string) => store.query('SELECT * FROM payout_tds_ledger WHERE payee_phone=? ORDER BY approved_at', [payee]);
let phoneSeq = 9200000000;
const nextPhone = () => String(++phoneSeq);

test('the server recomputes every rule-based payout from the configured rates', async () => {
  const cases: [string, object, string, string, string | null][] = [
    ['bank-accounts', { baseAmount: '1000' }, '750.00', '250.00', null],
    ['home-loans', { baseAmount: '100000' }, '99700.00', '300.00', null],
    ['personal-loans', { baseAmount: '100000' }, '98500.00', '1500.00', null],
    ['business-loans', { baseAmount: '100000' }, '98500.00', '1500.00', null],
    ['insta-loans', { baseAmount: '100000' }, '1600.00', '400.00', '1.60'],
    ['health-insurance', { baseAmount: '10000' }, '1000.00', '500.00', '10.00'],
    ['motor-insurance', { baseAmount: '10000', totalRatePercent: '18' }, '1100.00', '700.00', '11.00'],
    ['life-insurance', { commissionReceived: '25000' }, '5000.00', '0.00', '20.00'],
  ];
  for (const [product, calculation, customerAmount, paisamartAmount, rate] of cases) {
    const id = await ready(product);
    const payee = product.endsWith('-insurance') ? { payeePhone: partner } : {};
    const saved = await savePayout(id, { calculation, ...payee });
    expect(saved.status).toBe(200);
    const r = await row(id);
    expect([r.payout.customerAmount, r.payout.paisamartAmount]).toEqual([customerAmount, paisamartAmount]);
    expect(r.payout.calculation.customerBps === null ? null : (r.payout.calculation.customerBps / 100).toFixed(2)).toBe(rate);
    await approveBoth(id);
    const shown = (await visible(product.endsWith('-insurance') ? partner : applicant)).find(p => p.referenceNumber === id);
    expect(shown.customerAmount).toBe(customerAmount);
    if (rate) expect(shown.customerRatePercent).toBe(rate); else expect(shown.customerRatePercent).toBeUndefined();
  }
  const id = await ready('business-loans');
  expect((await savePayout(id, { calculation: { baseAmount: '100000' }, customerAmount: '1', paisamartAmount: '2' })).status).toBe(400);
  expect((await savePayout(id, { calculation: { baseAmount: '1000' } })).status).toBe(400); // payout would exceed the amount
  const card = await ready('credit-cards');
  expect((await savePayout(card, { calculation: { baseAmount: '1000' } })).status).toBe(400);
  expect((await savePayout(card, { customerAmount: '2000', paisamartAmount: '500' })).status).toBe(200);
});

test('Vehicle payout is 0.4% (New) or 1% (Used) of the disbursed amount; the condition comes from the application', async () => {
  const fresh = await ready('vehicle-loans', applicant, 'New Vehicle');
  const used = await ready('vehicle-loans', applicant, 'Used Vehicle');
  expect((await savePayout(fresh, { calculation: { baseAmount: '100000' } })).status).toBe(200);
  expect((await savePayout(used, { calculation: { baseAmount: '100000', vehicleCondition: 'Used Vehicle' } })).status).toBe(200);
  expect((await row(fresh)).payout.customerAmount).toBe('400.00');
  expect((await row(used)).payout.customerAmount).toBe('1000.00');
  expect((await row(used)).payout.paisamartAmount).toBe('0.00');
  expect((await savePayout(fresh, { calculation: { baseAmount: '100000', vehicleCondition: 'Used Vehicle' } })).status).toBe(400);
});

test('insurance payouts go only to a referring partner who is not the policyholder', async () => {
  for (const product of ['life-insurance', 'motor-insurance', 'health-insurance']) {
    const id = await ready(product);
    const calculation = product === 'life-insurance' ? { commissionReceived: '1000' } : { baseAmount: '1000', totalRatePercent: '15' };
    expect((await savePayout(id, { calculation })).status).toBe(400);
    expect((await savePayout(id, { calculation, payeePhone: applicant })).status).toBe(400);
    expect((await savePayout(id, { calculation, payeePhone: '+91 ' + applicant })).status).toBe(400);
    expect((await savePayout(id, { calculation, payeePhone: '12345' })).status).toBe(400);
    expect((await savePayout(id, { customerAmount: '10', paisamartAmount: '0' })).status).toBe(400);
    expect((await savePayout(id, { calculation, payeePhone: partner })).status).toBe(200);
    await approveBoth(id);
    expect((await visible(partner)).some(p => p.referenceNumber === id)).toBe(true);
    expect((await visible(applicant)).some(p => p.referenceNumber === id)).toBe(false);
  }
  // Loans and cards keep the applicant match unless a payee is set.
  const loan = await ready('business-loans');
  expect((await savePayout(loan, { customerAmount: '10.00', paisamartAmount: '1.00', payeePhone: partner })).status).toBe(200);
  await approveBoth(loan);
  expect((await visible(partner)).some(p => p.referenceNumber === loan)).toBe(true);
  expect((await visible(applicant)).some(p => p.referenceNumber === loan)).toBe(false);
});

test('finance fields: commission received, Paisa-Mart revenue and net payable never touch payout approvals', async () => {
  const id = await ready('life-insurance');
  let r = await row(id);
  expect(r.finance.commissionReceived).toBeNull();
  expect(r.finance.paisamartRevenue).toEqual({ value: null, manual: false });
  expect(r.finance.netPayable.value).toBeNull();
  expect((await savePayout(id, { calculation: { commissionReceived: '25000' }, payeePhone: partner })).status).toBe(200);
  expect((await approve(id, 'executive')).status).toBe(200);
  const approvalsBefore = (await row(id)).payout.approvals;
  expect((await finance(id, { commissionReceived: '25000' })).status).toBe(200);
  r = await row(id);
  expect(r.finance.commissionReceived).toBe('25000.00');
  expect(r.finance.paisamartRevenue).toEqual({ value: '20000.00', manual: false });
  expect(r.payout.approvals).toEqual(approvalsBefore);
  expect((await finance(id, { paisamartRevenue: '19000.50' })).status).toBe(200);
  expect((await row(id)).finance.paisamartRevenue).toEqual({ value: '19000.50', manual: true });
  expect((await finance(id, { paisamartRevenue: null })).status).toBe(200);
  expect((await row(id)).finance.paisamartRevenue).toEqual({ value: '20000.00', manual: false });
  expect((await finance(id, { netPayable: '4900.00' })).status).toBe(200);
  expect((await row(id)).finance.netPayable).toEqual({ value: '4900.00', manual: true });
  expect((await row(id)).payout.approvals).toEqual(approvalsBefore);
  expect((await approve(id, 'manager')).status).toBe(200);
  expect((await visible(partner)).some(p => p.referenceNumber === id)).toBe(true);
  for (const role of ['viewer', 'executive', 'manager']) expect((await finance(id, { commissionReceived: '1' }, role)).status).toBe(403);
  for (const bad of [{ commissionReceived: '-1' }, { tdsAmount: '1.001' }, { netPayable: 'abc' }]) expect((await finance(id, bad)).status).toBe(400);
  expect((await finance(id, { tdsAmount: '5000.01' })).status).toBe(400); // TDS cannot exceed the payout
  expect((await row(id, 'viewer')).finance).toBeUndefined();
});

test('legacy records without commission or finance data load as "not entered", never as zero revenue', async () => {
  const id = await ready('business-loans');
  expect((await savePayout(id, { customerAmount: '1250.25', paisamartAmount: '400.75' })).status).toBe(200);
  const legacy = await row(id);
  expect(legacy.payout.calculation).toBeUndefined();
  expect(legacy.finance.commissionReceived).toBeNull();
  expect(legacy.finance.paisamartRevenue.value).toBeNull();
  expect(legacy.finance.tds.bound).toBe(false);
  // An old-format operations row written before this feature (no finance object at all) still loads.
  const old = await ready('personal-loans', nextPhone()); // fresh payee: no earlier payouts this FY, so no TDS
  const r = await row(old);
  await store.query('UPDATE admin_operations SET payload=? WHERE id=?', [JSON.stringify({ stage: 'disbursed', updatedAt: new Date().toISOString(), payout: { customerAmount: '10.00', paisamartAmount: '1.00', currency: 'INR', revision: 1, editedBy: 'someone', editedAt: new Date().toISOString(), homeVersion: 0, approvals: {} } }), old]);
  const loaded = await row(old);
  expect(loaded.version).toBe(r.version);
  expect(loaded.finance.commissionReceived).toBeNull();
  expect(loaded.finance.paisamartRevenue.value).toBeNull();
  expect(loaded.finance.netPayable.value).toBe('10.00');
});

test('binding TDS is computed at final approval: threshold 19,999 / 20,000 / 20,001, PAN, catch-up and ordering', async () => {
  const withPan = (phone: string) => saveUserProfile({ phoneNumber: phone, name: 'Synthetic Partner', email: phone + '@example.test', occupation: 'Agent', qualification: 'Graduate', annualIncome: '5-10L', pincode: '500001', panCard: SYNTHETIC_PAN });
  async function single(amount: string, pan: boolean) {
    const payee = nextPhone(); if (pan) withPan(payee);
    const id = await ready('business-loans');
    expect((await savePayout(id, { customerAmount: amount, paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
    const preview = (await row(id)).finance.tds;
    expect(preview.bound).toBe(false);
    await approveBoth(id);
    const bound = (await row(id)).finance;
    const rows = await ledger(payee);
    expect(rows.length).toBe(1);
    expect(rows[0].fy).toBe(financialYear(new Date()));
    expect(rows[0].pan_status).toBe(pan ? 'on_file' : 'missing');
    return { preview, bound, rows };
  }
  expect((await single('19999.00', true)).bound.tds).toMatchObject({ value: '0.00', bound: true });
  expect((await single('20000.00', true)).bound.tds.value).toBe('0.00');
  const crossing = await single('20001.00', true);
  expect(crossing.preview.value).toBe('400.02');
  expect(crossing.bound.tds).toMatchObject({ value: '400.02', bound: true, manual: false, rate: '2.00', panStatus: 'on_file' });
  expect(crossing.bound.netPayable).toEqual({ value: '19600.98', manual: false });
  expect(crossing.rows[0].tds_paise).toBe(40002);
  expect((await single('19999.00', false)).bound.tds.value).toBe('0.00');
  expect((await single('20000.00', false)).bound.tds.value).toBe('0.00');
  expect((await single('20001.00', false)).bound.tds).toMatchObject({ value: '4000.20', rate: '20.00', panStatus: 'missing' });

  // Two payouts saved for one payee: whichever is approved second carries the whole-year catch-up.
  const payee = nextPhone(); withPan(payee);
  const first = await ready('business-loans'), second = await ready('personal-loans');
  expect((await savePayout(first, { customerAmount: '15000', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  expect((await savePayout(second, { customerAmount: '6000', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  expect((await row(second)).finance.tds.value).toBe('0.00'); // preview: nothing approved yet for this payee
  await approveBoth(second);
  expect((await row(second)).finance.tds.value).toBe('0.00');
  await approveBoth(first);
  expect((await row(first)).finance.tds.value).toBe('420.00'); // 2% of 21,000
  expect((await ledger(payee)).map((r: any) => r.tds_paise)).toEqual([0, 42000]);
});

test('manual TDS is stored in the ledger as manual; invalidated approvals leave the running total', async () => {
  const payee = nextPhone();
  const id = await ready('business-loans');
  expect((await savePayout(id, { customerAmount: '25000', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  expect((await finance(id, { tdsAmount: '123.45' })).status).toBe(200);
  expect((await row(id)).finance.tds).toMatchObject({ value: '123.45', manual: true, bound: false });
  await approveBoth(id);
  let rows = await ledger(payee);
  expect([rows[0].tds_paise, rows[0].tds_manual]).toEqual([12345, 1]);
  expect((await row(id)).finance.netPayable.value).toBe('24876.55');
  expect((await finance(id, { tdsAmount: '100.00' })).status).toBe(200);
  rows = await ledger(payee);
  expect([rows[0].tds_paise, rows[0].tds_manual]).toEqual([10000, 1]);
  expect((await finance(id, { tdsAmount: null })).status).toBe(200);
  rows = await ledger(payee);
  expect([rows[0].tds_paise, rows[0].tds_manual]).toEqual([500000, 0]); // 20% without PAN on 25,000 (whole-year catch-up)

  // Editing the amount clears approvals; the earlier ledger row no longer counts toward the year.
  expect((await savePayout(id, { customerAmount: '19000', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  const other = await ready('personal-loans');
  expect((await savePayout(other, { customerAmount: '1000', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  await approveBoth(other);
  rows = await ledger(payee);
  expect(rows.length).toBe(2);
  expect(rows[0].reversed_at).not.toBeNull();
  expect(rows[1].tds_paise).toBe(0); // 1,000 alone stays under the threshold

  // A manual TDS larger than a lowered payout falls back to the automatic value.
  expect((await finance(id, { tdsAmount: '5000.00' })).status).toBe(200);
  expect((await savePayout(id, { customerAmount: '4000', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  expect((await row(id)).finance.tds).toMatchObject({ manual: false, bound: false });
});

test('PAN values never appear in admin responses, customer responses or the audit log', async () => {
  const payee = nextPhone();
  saveUserProfile({ phoneNumber: payee, name: 'Synthetic Partner', email: payee + '@example.test', occupation: 'Agent', qualification: 'Graduate', annualIncome: '5-10L', pincode: '500001', panCard: SYNTHETIC_PAN });
  const id = await ready('business-loans');
  expect((await savePayout(id, { customerAmount: '100', paisamartAmount: '0', payeePhone: payee })).status).toBe(200);
  await approveBoth(id);
  for (const text of [await (await req('/applications')).text(), await (await req('/audit')).text(), JSON.stringify(await visible(payee)), JSON.stringify(await ledger(payee))])
    expect(text.includes(SYNTHETIC_PAN)).toBe(false);
  expect((await row(id)).finance.tds.panStatus).toBe('on_file');
});

test('payout rates are admin-editable, versioned and validated; saved payouts keep their snapshot', async () => {
  const current = await (await req('/payout-config')).json();
  expect(current.data.rules.insta).toEqual({ totalBps: 200, deductBps: 40 });
  expect((await req('/payout-config', 'viewer')).status).toBe(403);
  const id = await ready('insta-loans');
  expect((await savePayout(id, { calculation: { baseAmount: '100000' } })).status).toBe(200);
  const rules = { ...current.data.rules, insta: { totalBps: 250, deductBps: 50 } };
  expect((await req('/payout-config', 'ops', { version: current.data.version, rules }, 'PUT')).status).toBe(403);
  expect((await req('/payout-config', 'admin', { version: current.data.version, rules: { ...rules, insta: { totalBps: 10, deductBps: 50 } } }, 'PUT')).status).toBe(400);
  expect((await req('/payout-config', 'admin', { version: current.data.version, rules }, 'PUT')).status).toBe(200);
  expect((await req('/payout-config', 'admin', { version: current.data.version, rules }, 'PUT')).status).toBe(409);
  expect((await row(id)).payout.customerAmount).toBe('1600.00'); // unchanged until re-saved
  expect((await savePayout(id, { calculation: { baseAmount: '100000' } })).status).toBe(200);
  expect((await row(id)).payout.customerAmount).toBe('2000.00');
  const latest = await (await req('/payout-config')).json();
  expect((await req('/payout-config', 'admin', { version: latest.data.version, rules: current.data.rules }, 'PUT')).status).toBe(200);
  expect((await (await req('/audit')).json()).data.some((e: any) => e.action === 'payout_config_update')).toBe(true);
});

test('referral bonus: first Disbursed loan or Card Activation only, insurance excluded, dual approval, cap at 50 per FY', async () => {
  const referrer = nextPhone(), referee = nextPhone();
  expect((await req('/referrals/links', 'ops', { refereePhone: referee, referrerPhone: referee })).status).toBe(400);
  expect((await req('/referrals/links', 'viewer', { refereePhone: referee, referrerPhone: referrer })).status).toBe(403);
  expect((await req('/referrals/links', 'ops', { refereePhone: referee, referrerPhone: referrer })).status).toBe(200);
  expect((await req('/referrals/bonuses', 'ops', { refereePhone: referee })).status).toBe(400); // nothing qualifying yet
  await ready('life-insurance', referee);
  expect((await req('/referrals/bonuses', 'ops', { refereePhone: referee })).status).toBe(400); // insurance excluded
  const loan = await ready('business-loans', referee);
  const created = await req('/referrals/bonuses', 'ops', { refereePhone: referee });
  expect(created.status).toBe(200);
  const bonusId = (await created.json()).id;
  expect((await req('/referrals/bonuses', 'ops', { refereePhone: referee })).status).toBe(409); // once per referee
  let bonus = (await (await req('/referrals')).json()).data.bonuses.find((b: any) => b.id === bonusId);
  expect([bonus.amount, bonus.applicationId, bonus.status]).toEqual(['500.00', loan, 'pending']);
  expect((await req('/referrals/bonuses/' + bonusId + '/approve', 'ops', { version: bonus.version })).status).toBe(403);
  expect((await req('/referrals/bonuses/' + bonusId + '/approve', 'executive', { version: bonus.version })).status).toBe(200);
  expect((await visible(referrer)).some(p => p.productType === 'referral-bonus')).toBe(false);
  bonus = (await (await req('/referrals')).json()).data.bonuses.find((b: any) => b.id === bonusId);
  expect((await req('/referrals/bonuses/' + bonusId + '/approve', 'executive', { version: bonus.version })).status).toBe(409);
  expect((await req('/referrals/bonuses/' + bonusId + '/approve', 'manager', { version: bonus.version })).status).toBe(200);
  const shown = (await visible(referrer)).find(p => p.productType === 'referral-bonus');
  expect(shown.customerAmount).toBe('500.00');
  const rows = await ledger(referrer);
  expect([rows.length, rows[0].kind, rows[0].gross_paise, rows[0].tds_paise]).toEqual([1, 'referral', 50000, 0]);

  // Card Activation also qualifies.
  const cardReferrer = nextPhone(), cardReferee = nextPhone();
  expect((await req('/referrals/links', 'ops', { refereePhone: cardReferee, referrerPhone: cardReferrer })).status).toBe(200);
  await ready('credit-cards', cardReferee);
  expect((await req('/referrals/bonuses', 'ops', { refereePhone: cardReferee })).status).toBe(200);

  // Cap: with 49 bonuses already this FY the 50th is allowed and the 51st is refused.
  const busy = nextPhone(), fy = financialYear(new Date());
  for (let i = 0; i < 49; i++)
    await store.query("INSERT INTO referral_bonuses (id,referrer_phone,referee_phone,application_id,fy,amount_paise,version,payload,created_by,created_at) VALUES (?,?,?,?,?,50000,0,'{}','seed',?)", [crypto.randomUUID(), busy, 'seed-' + i, 'seed', fy, new Date().toISOString()]);
  for (const n of [50, 51]) {
    const referred = nextPhone();
    expect((await req('/referrals/links', 'ops', { refereePhone: referred, referrerPhone: busy })).status).toBe(200);
    await ready('personal-loans', referred);
    expect((await req('/referrals/bonuses', 'ops', { refereePhone: referred })).status).toBe(n === 50 ? 200 : 409);
  }
});
