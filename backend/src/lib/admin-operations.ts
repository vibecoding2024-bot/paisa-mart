import { Database } from "bun:sqlite";
import type { AuthClaims } from "./auth-token";
import { isReviewPhone, REVIEW_ACCOUNT_REFUSAL } from "./review-account";
import { SERVICE_SOURCES, initializeServiceApplications } from './service-application-store';
import {
  DEFAULT_PAYOUT_CONFIG, PAYOUT_MILESTONE, PayoutRuleError, REFERRAL_QUALIFYING, calculatePayout, calculateTds, financialYear,
  formatBps, formatPaise, isInsuranceProduct, isPayoutProduct, normalizePayeePhone, paisamartRevenuePaise, parseRupees,
  parseSignedRupees, phoneKey, referralCapAllows, validatePayoutConfig,
  type PayoutCalculation, type PayoutCalculationInput, type PayoutConfig,
} from './payout-rules';
import { panStatuses, type PanStatus } from './payee-pan';

export type Role = "admin" | "ops" | "viewer" | "executive" | "manager";
export type Actor = { id: string; email: string; role: Role };
export class OperationsError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
const url =
  process.env.HOME_LOANS_DATABASE_URL ??
  process.env.DATABASE_URL ??
  process.env.POSTGRES_URL;
const db = url
  ? null
  : new Database(process.env.LEADS_DB ?? process.env.TXN_DB ?? "payments.db");
let sql: any;
let ready: Promise<void> | undefined;
let queue = Promise.resolve();
export async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const previous = queue;
  let release!: () => void;
  queue = new Promise<void>((r) => {
    release = r;
  });
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}
export async function query(
  text: string,
  params: any[] = [],
  tx?: any,
): Promise<any[]> {
  if (!url) return db!.query(text).all(...params) as any[];
  if (!sql) {
    const postgres = (await import("postgres")).default;
    sql = postgres(url, { max: 3 });
  }
  let i = 0;
  return (tx ?? sql).unsafe(
    text.replace(/\?/g, () => "$" + ++i),
    params,
  );
}
async function transaction<T>(fn: (tx?: any) => Promise<T>): Promise<T> {
  if (url) {
    await query("SELECT 1");
    return sql.begin(fn);
  }
  db!.run("BEGIN IMMEDIATE");
  try {
    const result = await fn();
    db!.run("COMMIT");
    return result;
  } catch (e) {
    db!.run("ROLLBACK");
    throw e;
  }
}
export async function migrate() {
  if (!ready)
    ready = (async () => {
      for (const ddl of [
        `CREATE TABLE IF NOT EXISTS admin_operations (id TEXT PRIMARY KEY, version INTEGER NOT NULL, payload TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS admin_audit (id TEXT PRIMARY KEY, actor TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, details TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS admin_staff (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS admin_records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, version INTEGER NOT NULL, payload TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS admin_commission_rules (id TEXT PRIMARY KEY, provider TEXT NOT NULL, product TEXT NOT NULL, effective_from TEXT NOT NULL, effective_to TEXT, terms TEXT NOT NULL, approved_by TEXT, version INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS admin_finance_ledger (id TEXT PRIMARY KEY, application_id TEXT NOT NULL, rule_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('estimated','earned','approved','payable','paid','reversed','disputed')), amount_minor BIGINT NOT NULL, currency TEXT NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL, approved_by TEXT, idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)`,
        // Additive (December 2026): admin-editable payout rates, per-payee TDS ledger and referral bonuses.
        `CREATE TABLE IF NOT EXISTS admin_payout_config (key TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL DEFAULT '{}', updated_by TEXT, updated_at TEXT)`,
        `CREATE TABLE IF NOT EXISTS payout_tds_ledger (id TEXT PRIMARY KEY, payee_phone TEXT NOT NULL, fy TEXT NOT NULL, entity_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'payout', revision INTEGER NOT NULL, approval_key TEXT NOT NULL, gross_paise BIGINT NOT NULL, tds_paise BIGINT NOT NULL, rate_bps INTEGER NOT NULL, pan_status TEXT NOT NULL, tds_manual INTEGER NOT NULL DEFAULT 0, approved_at TEXT NOT NULL, reversed_at TEXT, reversal_reason TEXT)`,
        `CREATE INDEX IF NOT EXISTS payout_tds_ledger_payee_fy ON payout_tds_ledger (payee_phone, fy)`,
        `CREATE TABLE IF NOT EXISTS referral_links (referee_phone TEXT PRIMARY KEY, referrer_phone TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS referral_bonuses (id TEXT PRIMARY KEY, referrer_phone TEXT NOT NULL, referee_phone TEXT NOT NULL UNIQUE, application_id TEXT NOT NULL, fy TEXT NOT NULL, amount_paise BIGINT NOT NULL DEFAULT 50000, version INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
      ])
        await query(ddl);
    })().catch((e) => {
      ready = undefined;
      throw e;
    });
  return ready;
}
export async function audit(
  actor: Actor,
  action: string,
  entity: string,
  details: object = {},
  tx?: any,
) {
  await query(
    "INSERT INTO admin_audit (id,actor,at,action,entity,details) VALUES (?,?,?,?,?,?)",
    [
      crypto.randomUUID(),
      actor.email,
      new Date().toISOString(),
      action,
      entity,
      JSON.stringify(details),
    ],
    tx,
  );
}
export async function actorFromClaims(
  claims: AuthClaims | null,
): Promise<Actor | null> {
  if (!claims || !["admin", "ops", "viewer", "executive", "manager"].includes(claims.role ?? ""))
    return null;
  await migrate();
  if (claims.sub.startsWith("staff:")) {
    const row = (
      await query(
        "SELECT id,email,role FROM admin_staff WHERE id = ? AND active = 1",
        [claims.sub.slice(6)],
      )
    )[0];
    return row && ["admin", "ops", "viewer", "executive", "manager"].includes(row.role) ? row : null;
  }
  // Preserve the existing environment-admin token contract; other staff must have a live database record.
  const email = (
    process.env.ADMIN_EMAIL || "admin@paisamart.com"
  ).toLowerCase();
  return claims.role === "admin" && claims.sub === "admin:" + email
    ? { id: "admin-1", email, role: "admin" }
    : null;
}
export async function staffLogin(email: string, password: string) {
  await migrate();
  const row = (
    await query("SELECT * FROM admin_staff WHERE email = ? AND active = 1", [
      email.toLowerCase(),
    ])
  )[0];
  if (!row || !(await Bun.password.verify(password, row.password_hash)))
    return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as Role,
    createdAt: row.created_at,
  };
}
export async function staffList() {
  return query(
    'SELECT id,email,name,role,active,version,created_at AS "createdAt" FROM admin_staff ORDER BY email',
  );
}
export async function saveStaff(input: any, actor: Actor) {
  if (actor.role !== "admin")
    throw new OperationsError("Administrator access required", 403);
  const passwordHash = input.password
    ? await Bun.password.hash(input.password)
    : null;
  return transaction(async (tx) => {
    const id = input.id ?? crypto.randomUUID();
    if (input.id) {
      if (actor.id === id)
        throw new OperationsError("You cannot change your own access");
      const row = (
        await query(
          "SELECT * FROM admin_staff WHERE id = ?" + (url ? " FOR UPDATE" : ""),
          [id],
          tx,
        )
      )[0];
      if (!row) throw new OperationsError("Staff member not found", 404);
      if (row.version !== input.version)
        throw new OperationsError("Staff record changed. Refresh first.", 409);
      await query(
        "UPDATE admin_staff SET name=?,role=?,active=?,password_hash=?,version=? WHERE id=?",
        [
          input.name,
          input.role,
          input.active ? 1 : 0,
          passwordHash ?? row.password_hash,
          row.version + 1,
          id,
        ],
        tx,
      );
    } else {
      if (!passwordHash)
        throw new OperationsError("An initial password is required");
      if (
        input.email.toLowerCase() ===
        (process.env.ADMIN_EMAIL || "admin@paisamart.com").toLowerCase()
      )
        throw new OperationsError("Reserved administrator email");
      if (
        (
          await query(
            "SELECT id FROM admin_staff WHERE email=?",
            [input.email.toLowerCase()],
            tx,
          )
        ).length
      )
        throw new OperationsError("Email already exists", 409);
      await query(
        "INSERT INTO admin_staff(id,email,name,role,password_hash,active,version,created_at) VALUES(?,?,?,?,?,1,0,?)",
        [
          id,
          input.email.toLowerCase(),
          input.name,
          input.role,
          passwordHash,
          new Date().toISOString(),
        ],
        tx,
      );
    }
    // Role changes/revocation must not leave old signatures reusable later.
    if (input.id) for (const record of await query('SELECT * FROM admin_operations', [], tx)) {
      const payload = parse(record.payload);
      if (Object.values(payload.payout?.approvals ?? {}).some((a: any) => a.actorId === id)) {
        payload.payout.approvals = {};
        await query('UPDATE admin_operations SET version=?,payload=? WHERE id=?', [record.version + 1, JSON.stringify(payload), record.id], tx);
        await audit(actor, 'payout_approvals_invalidated', record.id, { reason: 'staff_access_changed', staffId: id }, tx);
      }
    }
    await audit(
      actor,
      "permission_change",
      id,
      { role: input.role, active: input.active ?? true },
      tx,
    );
    return { id };
  });
}
const sources = [
  ...SERVICE_SOURCES.map(source => ({ ...source, env: 'HOME_LOANS_DATABASE_URL' })),
  {
    table: "home_loan_leads",
    kind: "home-loans",
    prefix: "HL",
    env: "HOME_LOANS_DATABASE_URL",
  },
  {
    table: "personal_loan_applications",
    kind: "personal-loans",
    prefix: "PL",
    env: "PERSONAL_LOANS_DATABASE_URL",
  },
  {
    table: "personal_loan_leads",
    kind: "personal-loans",
    prefix: "PL-LEGACY",
    env: "PERSONAL_LOANS_DATABASE_URL",
  },
  {
    table: "business_loan_leads",
    kind: "business-loans",
    prefix: "BL",
    env: "BUSINESS_LOANS_DATABASE_URL",
  },
  {
    table: "vehicle_loan_leads",
    kind: "vehicle-loans",
    prefix: "VL",
    env: "VEHICLE_LOANS_DATABASE_URL",
  },
  {
    table: "life_insurance_leads",
    kind: "life-insurance",
    prefix: "LI",
    env: "LIFE_INSURANCE_DATABASE_URL",
  },
] as const;
async function exists(table: string) {
  return url
    ? !!(await query("SELECT to_regclass(?) AS name", [table]))[0]?.name
    : !!(
        await query(
          "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
          [table],
        )
      )[0];
}
function parse(value: any) {
  return typeof value === "string" ? JSON.parse(value) : (value ?? {});
}
const homeMap: Record<string, string> = {
  new: "new",
  contacted: "eligibility_check",
  documents_pending: "kyc_pending",
  application_submitted: "submitted",
  underwriting: "kyc_completed",
  sanctioned: "approved",
  disbursed: "disbursed",
  rejected_dropped: "rejected",
};
export async function applications(actor: Actor) {
  await migrate();
  await initializeServiceApplications();
  const rows: any[] = [];
  const financeRows: { row: any; op: any; payee: string }[] = [];
  const availability: Record<string, string> = {};
  const metadata = new Map(
    (await query("SELECT * FROM admin_operations")).map((r) => [
      r.id,
      { ...parse(r.payload), version: r.version },
    ]),
  );
  const workflows = (await exists("home_loan_workflow"))
    ? new Map(
        (await query("SELECT * FROM home_loan_workflow")).map((r) => [
          r.lead_id,
          r,
        ]),
      )
    : new Map();
  for (const source of sources) {
    if (
      (process.env[source.env] ??
        process.env.DATABASE_URL ??
        process.env.POSTGRES_URL) !== url
    ) {
      availability[source.table] =
        "unavailable: separate service database requires an adapter";
      continue;
    }
    if (!(await exists(source.table))) {
      availability[source.table] = "unavailable: source table not initialized";
      continue;
    }
    availability[source.table] = "available";
    for (const row of await query("SELECT * FROM " + source.table)) {
      const payload = parse(row.payload);
      const field = (camel: string, snake: string = camel) =>
        row[camel] ?? row[snake] ?? payload[camel] ?? "";
      const id = source.prefix + "-" + row.id;
      const op = metadata.get(id) ?? {};
      const workflow = workflows.get(String(row.id));
      const homeStage =
        source.kind === "home-loans" ? (workflow?.stage ?? "new") : null;
      const createdAt = new Date(
        field("createdAt", "created_at"),
      ).toISOString();
      const history = homeStage
        ? parse(workflow?.history ?? "[]").map(
            (h: any, index: number, events: any[]) => ({
              fromStage: index === 0 ? "new" : homeMap[events[index - 1].stage],
              toStage: homeMap[h.stage],
              changedAt: h.at,
              changedBy: h.actor,
              note: h.note,
            }),
          )
        : (op.history ?? []);
      const phone = String(field("phoneNumber", "phone_number"));
      const extraDetails: Record<string, string> = {
        "Loan Amount Required": String(field("loanAmountRequired", "loan_amount_required")),
        "Internal processing stage": homeStage ?? op.stage ?? "new",
        "Provider decision": op.providerDecision ?? "unconfirmed",
      };
      if (actor.role !== "viewer") {
        const detailFields: Record<string, [string, string?]> = {
          "Business Type": ["businessType", "business_type"],
          "CIBIL Score": ["cibil"],
          "Date of Birth": ["dateOfBirth", "date_of_birth"],
          "Monthly Income": ["monthlyIncome", "monthly_income"],
          "Existing EMI": ["existingEmi", "existing_emi"],
          "Loan Purpose": ["loanPurpose", "loan_purpose"],
          "Other Loan Purpose": ["loanPurposeOtherText", "loan_purpose_other_text"],
          "Selected Life Insurer": ["selectedLifeInsurer", "selected_life_insurer"],
          "Policy Type": ["policyType", "policy_type"],
          "Premium Slab": ["premiumSlab", "premium_slab"],
          "Custom Premium Amount": ["premiumOtherAmount", "premium_other_amount"],
          "Vehicle Condition": ["vehicleCondition", "vehicle_condition"],
          "Vehicle Type": ["vehicleType", "vehicle_type"],
          Occupation: ["occupation"],
          "Product": ["productName"],
          "Selected Members": ["selectedMembers"],
          "Elder Age": ["elderAge"],
          "Children Count": ["childrenCount"],
          "Pincode": ["pincode"],
          "Pre-existing Disease": ["preExistingDisease"],
          "Vehicle Category": ["vehicleCategory"],
          "Vehicle Type Details": ["vehicleTypeOther"],
          "Insurance Type": ["insuranceType"],
          "Model Year": ["modelYear"],
          "Vehicle Number": ["vehicleNumber"],
          "Registration Year": ["registrationYear"],
          "Insurance Expiry Date": ["insuranceExpiryDate"],
        };
        for (const [label, [camel, snake]] of Object.entries(detailFields)) {
          const value = field(camel, snake);
          if (value !== "") extraDetails[label] = String(value);
        }
      }
      const testAccount = isReviewPhone(phone);
      rows.push({
        id,
        sourceTable: source.table,
        sourceId: String(row.id),
        referenceNumber: id,
        testAccount,
        userName: (testAccount ? "TEST – Play review · " : "") + (field("fullName", "full_name") || "Name not recorded"),
        mobile: actor.role === "viewer" ? "******" + phone.slice(-4) : phone,
        email: "",
        productType: source.kind,
        provider: op.provider || field("provider") || "Not recorded",
        providerDecision: op.providerDecision ?? "unconfirmed",
        providerEvidence:
          actor.role === "viewer" ? "" : (op.providerEvidence ?? ""),
        stage: homeStage ? homeMap[homeStage] : (op.stage ?? "new"),
        payoutStatus: op.payoutStatus ?? null,
        ...(actor.role !== 'viewer' ? {
          payoutEligible: payoutEligible(source.kind, homeStage ? homeMap[homeStage] : op.stage),
          payout: op.payout ? { ...op.payout, approvals: source.kind === 'home-loans' && op.payout.homeVersion !== (workflow?.version ?? 0) ? {} : op.payout.approvals } : null,
        } : {}),
        homeStage,
        homeVersion: workflow?.version ?? 0,
        outcome:
          !op.providerDecision || op.providerDecision === "unconfirmed"
            ? "pending"
            : op.providerDecision,
        createdAt,
        // Assignment metadata and the Home pipeline update independently.
        // Neither timestamp may hide a later change from the other source.
        updatedAt: new Date(
          Math.max(
            Date.parse(createdAt),
            ...[op.updatedAt, ...history.map((event: any) => event.changedAt)]
              .map((value) => Date.parse(value))
              .filter(Number.isFinite),
          ),
        ).toISOString(),
        assignedOwner: op.assignedOwner ?? "",
        priority: op.priority ?? "medium",
        creditScore:
          actor.role !== "viewer" && field("cibil")
            ? Number(field("cibil"))
            : undefined,
        city: field("city"),
        state: field("state"),
        source: field("source") || source.table,
        followUpDate: op.followUpDate ?? undefined,
        notes: actor.role === "viewer" ? [] : (op.notes ?? []),
        stageHistory: actor.role === "viewer" ? [] : history,
        consentGiven: payload.consentGiven === true,
        consentStatus:
          payload.consentGiven === true ? "recorded" : "not recorded",
        version: op.version ?? 0,
        extraDetails,
      });
      if (actor.role !== "viewer")
        financeRows.push({ row: rows[rows.length - 1], op, payee: payeeOf(source.kind, op.payout, phone) });
    }
  }
  if (financeRows.length) {
    const context = await financeContext(financeRows.map((f) => f.payee), metadata);
    for (const f of financeRows) f.row.finance = financeView(f.op, f.payee, f.row.payout, context);
  }
  // Source-qualified IDs retain legacy and current records; never guess duplicates from a phone number.
  return {
    data: rows.sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    ),
    availability,
  };
}
export function filterApplications(rows: any[], filters: any) {
  const today = new Date(
    new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) +
      "T00:00:00+05:30",
  ).getTime();
  const start =
    filters.period === "today"
      ? today
      : filters.period === "7days"
        ? today - 6 * 86400000
        : filters.period === "30days"
          ? today - 29 * 86400000
          : -Infinity;
  const end = today + 86400000;
  return rows.filter(
    (r) =>
      (!filters.search ||
        [r.id, r.userName, r.mobile, r.provider].some((v) =>
          String(v).toLowerCase().includes(filters.search.toLowerCase()),
        )) &&
      (!filters.product ||
        filters.product === "all" ||
        r.productType === filters.product) &&
      (!filters.stage ||
        filters.stage === "all" ||
        r.stage === filters.stage) &&
      (!filters.owner || r.assignedOwner === filters.owner) &&
      (!filters.outcome ||
        filters.outcome === "all" ||
        r.outcome === filters.outcome) &&
      (!filters.priority ||
        filters.priority === "all" ||
        r.priority === filters.priority) &&
      new Date(r.createdAt).getTime() >= start &&
      (filters.period === "all" ||
        !filters.period ||
        new Date(r.createdAt).getTime() < end),
  );
}
export async function updateApplication(id: string, input: any, actor: Actor) {
  if (!["admin", "ops"].includes(actor.role))
    throw new OperationsError("Operations access required", 403);
  const lead = (await applications(actor)).data.find((x) => x.id === id);
  if (!lead) throw new OperationsError("Application not found", 404);
  if (input.payoutStatus && !["home-loans", "business-loans", "personal-loans", "vehicle-loans", "insta-loans", "gold-loans"].includes(lead.productType))
    throw new OperationsError("Payout selection is available for loans only");
  if (input.stage && lead.productType === "home-loans")
    throw new OperationsError(
      "Use the existing Home Loan pipeline to preserve its stages",
    );
  const loanProducts = ["business-loans", "personal-loans", "vehicle-loans"];
  const loanStages = [
    "new",
    "eligibility_check",
    "kyc_pending",
    "submitted",
    "kyc_completed",
    "approved",
    "disbursed",
    "rejected",
  ];
  const existingStages = [
    "new",
    "eligibility_check",
    "kyc_pending",
    "kyc_completed",
    "submitted",
    "closed",
  ];
  const serviceProducts = ["credit-cards", "bank-accounts", "insta-loans", "health-insurance", "motor-insurance", "life-insurance"];
  const serviceStages = ["new", "submitted", ...(lead.productType === "insta-loans" ? ["disbursed", "rejected"] : ["approved"])];
  if (
    input.stage &&
    (loanProducts.includes(lead.productType)
      ? !loanStages.includes(input.stage)
      : !(serviceProducts.includes(lead.productType) ? serviceStages : existingStages).includes(input.stage))
  )
    throw new OperationsError("This stage is not available for the selected product");
  if (input.assignedOwner) {
    const staff = await staffList();
    const valid = [
      (process.env.ADMIN_EMAIL || "admin@paisamart.com").toLowerCase(),
      ...staff
        .filter((x) => x.active && x.role !== "viewer")
        .map((x) => x.email),
    ];
    if (!valid.includes(input.assignedOwner))
      throw new OperationsError("Select an active operations owner");
  }
  if (
    input.providerDecision &&
    input.providerDecision !== "unconfirmed" &&
    (!input.providerEvidence?.trim() || !input.provider?.trim())
  )
    throw new OperationsError("Recorded provider and evidence are required");
  return transaction(async (tx) => {
    if (url) await query("SELECT pg_advisory_xact_lock(hashtext(?))", [id], tx);
    const row = (
      await query("SELECT * FROM admin_operations WHERE id=?", [id], tx)
    )[0];
    const current = parse(row?.payload);
    const version = row?.version ?? 0;
    if (version !== input.version)
      throw new OperationsError(
        "Application changed. Refresh and try again.",
        409,
      );
    // A final service milestone must retain its evidence on later edits too.
    // Existing loan transition rules, including Personal Loan, stay unchanged.
    const effectiveStage = serviceProducts.includes(lead.productType)
      ? input.stage ?? current.stage : input.stage;
    // Business Sanctioned is an internal processing stage. Provider decisions
    // remain separately recorded, just as they are in the Home pipeline.
    if ((effectiveStage === "approved" && lead.productType !== 'business-loans') || (lead.productType === 'insta-loans' && effectiveStage === 'disbursed')) {
      const requiredDecision = effectiveStage === 'disbursed' ? 'disbursed' : 'approved';
      const providerDecision =
        input.providerDecision ?? current.providerDecision ?? "unconfirmed";
      const provider = input.provider ?? current.provider;
      const providerEvidence = input.providerEvidence ?? current.providerEvidence;
      if (
        providerDecision !== requiredDecision ||
        !provider?.trim() ||
        !providerEvidence?.trim()
      )
        throw new OperationsError(
          requiredDecision === 'disbursed'
            ? "Record provider disbursement and evidence before confirming this milestone"
            : "Record provider approval and evidence before confirming this milestone",
        );
    }
    const at = new Date().toISOString();
    const next = { ...current, updatedAt: at };
    for (const key of [
      "stage",
      "assignedOwner",
      "priority",
      "followUpDate",
      "provider",
      "providerDecision",
      "providerEvidence",
      "payoutStatus",
    ])
      if (input[key] !== undefined) next[key] = input[key];
    if (input.stage && input.stage !== current.stage && current.payout) {
      next.payout = { ...current.payout, approvals: {} };
      await audit(actor, 'payout_approvals_invalidated', id, { reason: 'stage_change', revision: current.payout.revision }, tx);
    }
    if (input.note)
      next.notes = [
        ...(current.notes ?? []),
        {
          id: crypto.randomUUID(),
          text: input.note,
          createdBy: actor.email,
          createdAt: at,
        },
      ];
    if (input.stage)
      next.history = [
        ...(current.history ?? []),
        {
          fromStage: current.stage ?? "new",
          toStage: input.stage,
          changedBy: actor.email,
          changedAt: at,
          note: input.note ?? "",
        },
      ];
    await query(
      "INSERT INTO admin_operations(id,version,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,payload=excluded.payload",
      [id, version + 1, JSON.stringify(next)],
      tx,
    );
    if (lead.sourceTable === "personal_loan_applications" && input.stage) {
      const labels: Record<string, string> = {
        new: "Received",
        eligibility_check: "Under review",
        kyc_pending: "Documents pending",
        kyc_completed: "Documents reviewed",
        submitted: "Submitted for processing",
        closed: "Closed",
        approved: "Sanctioned",
        disbursed: "Disbursed",
        rejected: "Rejected / dropped",
      };
      await query(
        "UPDATE personal_loan_applications SET status=? WHERE id=?",
        [labels[input.stage] ?? input.stage, lead.sourceId],
        tx,
      );
    }
    await audit(
      actor,
      "application_update",
      id,
      {
        fields: Object.keys(input).filter(
          (k) => k !== "version" && k !== "note",
        ),
        fromVersion: version,
        toVersion: version + 1,
        changes: Object.fromEntries(Object.keys(input)
          .filter(key => key !== 'version' && key !== 'note')
          .map(key => [key, { before: current[key] ?? (key === 'stage' ? 'new' : null), after: next[key] }])),
      },
      tx,
    );
    return { version: version + 1 };
  });
}
export async function records(kind: string) {
  return (
    await query("SELECT * FROM admin_records WHERE kind=? ORDER BY id", [kind])
  ).map((r) => ({ id: r.id, kind, version: r.version, ...parse(r.payload) }));
}
export async function saveRecord(kind: string, input: any, actor: Actor) {
  if (!["admin", "ops"].includes(actor.role) || (kind === "partner" && actor.role !== "admin"))
    throw new OperationsError("Permission denied", 403);
  return transaction(async (tx) => {
    const id = input.id ?? crypto.randomUUID();
    if (url) await query("SELECT pg_advisory_xact_lock(hashtext(?))", [id], tx);
    const row = (
      await query("SELECT * FROM admin_records WHERE id=?", [id], tx)
    )[0];
    if (input.id && (!row || row.kind !== kind))
      throw new OperationsError("Record not found", 404);
    if (row && row.version !== input.version)
      throw new OperationsError("Record changed. Refresh first.", 409);
    const { id: unused, version: unusedVersion, ...fields } = input;
    const previous = parse(row?.payload);
    const payload = {
      status: "open",
      applicationId: "",
      owner: "",
      note: "",
      reason: "",
      dueAt: "",
      ...previous,
      ...fields,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.email,
    };
    payload.history = [
      ...(previous.history ?? []),
      { at: payload.updatedAt, actor: actor.email, changes: fields },
    ];
    if (!row) {
      payload.createdAt = payload.updatedAt;
      payload.createdBy = actor.email;
    }
    await query(
      "INSERT INTO admin_records(id,kind,version,payload) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,payload=excluded.payload",
      [id, kind, (row?.version ?? -1) + 1, JSON.stringify(payload)],
      tx,
    );
    await audit(
      actor,
      kind + "_update",
      id,
      { fields: Object.keys(fields) },
      tx,
    );
    return { id };
  });
}
export async function auditList() {
  return (
    await query("SELECT * FROM admin_audit ORDER BY at DESC LIMIT 500")
  ).map((r) => ({
    id: r.id,
    adminUser: r.actor,
    timestamp: r.at,
    action: r.action,
    entityId: r.entity,
    entityType: "lead",
    details: parse(r.details),
  }));
}
// Read only the existing local customer/transaction stores. Never return raw gateway payloads or KYC identifiers.
export function localDirectory(
  kind: "customers" | "transactions",
  actor: Actor,
) {
  const path =
    kind === "customers"
      ? (process.env.USER_DB ?? process.env.TXN_DB ?? "payments.db")
      : (process.env.TXN_DB ?? "payments.db");
  let connection: Database;
  try {
    connection = new Database(path, { readonly: true });
  } catch {
    return {
      available: false,
      data: [],
      message: "Configured source database is unavailable",
    };
  }
  try {
    const table = kind === "customers" ? "user_profiles" : "txns";
    if (
      !connection
        .query("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(table)
    )
      return {
        available: false,
        data: [],
        message: "Source table is not initialized",
      };
    if (kind === "transactions")
      return {
        available: true,
        data: connection
          .query(
            "SELECT merchantRefId,txnId,amount,status,createdAt,updatedAt FROM txns ORDER BY createdAt DESC",
          )
          .all(),
      };
    const rows = connection
      .query(
        "SELECT phoneNumber,name,email,kycStatus,createdAt,updatedAt FROM user_profiles ORDER BY name",
      )
      .all() as any[];
    return {
      available: true,
      data: rows.map((r) => ({
        ...r,
        phoneNumber:
          actor.role === "viewer"
            ? "******" + r.phoneNumber.slice(-4)
            : r.phoneNumber,
        email: actor.role === "viewer" ? "Restricted" : r.email,
      })),
    };
  } finally {
    connection.close();
  }
}


export type PayoutApprovalRole = 'executive' | 'manager';
export type PayoutApprovals = Partial<Record<PayoutApprovalRole, { actorId: string; email: string; at: string; revision: number }>>;
/** Calculation stored with a payout: the rule result plus the inputs and rate version used (later rate edits never change it). */
export type StoredCalculation = PayoutCalculation & { inputs: PayoutCalculationInput; configVersion: number };
export type EligiblePayout = {
  customerAmount: string; paisamartAmount: string; currency: 'INR'; revision: number;
  editedBy: string; editedAt: string; homeVersion: number;
  approvals: PayoutApprovals;
  /** Referring partner who receives the payout (required for insurance). Absent: the applicant (loans and cards only). */
  payeePhone?: string;
  calculation?: StoredCalculation;
};
/** Finance fields kept beside (not inside) the payout, so editing them never touches payout approvals. */
export type PayoutFinance = {
  commissionReceived?: string | null;
  paisamartRevenue?: string; paisamartRevenueManual?: boolean;
  tdsAmount?: string; tdsManual?: boolean;
  netPayable?: string; netPayableManual?: boolean;
  tdsBound?: { ledgerId: string; approvalKey: string; fy: string; rateBps: number; panStatus: PanStatus; autoTdsPaise: number; fyTotalPaise: number; at: string };
  editedBy?: string; editedAt?: string;
};
export function payoutEligible(product: string, stage: string | undefined): boolean {
  return isPayoutProduct(product) && stage === PAYOUT_MILESTONE[product];
}
function rule<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof PayoutRuleError) throw new OperationsError(error.message);
    throw error;
  }
}
/** Who receives a payout: the recorded partner, else the applicant. Insurance never pays the policyholder. */
function payeeOf(product: string, payout: EligiblePayout | undefined | null, applicantPhone: string): string {
  return payout?.payeePhone ?? (isInsuranceProduct(product) ? '' : phoneKey(applicantPhone));
}
function approvalKey(approvals: PayoutApprovals | undefined): string {
  const e = approvals?.executive, m = approvals?.manager;
  return e && m ? `${e.actorId}@${e.at}|${m.actorId}@${m.at}` : '';
}
async function validPair(approvals: PayoutApprovals | undefined, revision: number, tx?: any): Promise<boolean> {
  const e = approvals?.executive, m = approvals?.manager;
  if (!e || !m || e.actorId === m.actorId || e.revision !== revision || m.revision !== revision) return false;
  for (const [role, approval] of [['executive', e], ['manager', m]] as const) {
    const staff = (await query('SELECT role,active FROM admin_staff WHERE id=?', [approval.actorId], tx))[0];
    if (!staff?.active || staff.role !== role) return false;
  }
  return true;
}
export function currencyAmount(value: string): string {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(value))
    throw new OperationsError('Enter a non-negative amount with at most two decimal places');
  const [whole, fraction = ''] = value.split('.');
  return whole + '.' + fraction.padEnd(2, '0');
}
async function payoutContext(id: string, tx?: any) {
  const source = [...sources].sort((a,b) => b.prefix.length - a.prefix.length).find(s => id.startsWith(s.prefix + '-'));
  if (!source || !await exists(source.table)) throw new OperationsError('Application not found', 404);
  const sourceId = id.slice(source.prefix.length + 1);
  const lead = (await query('SELECT * FROM ' + source.table + ' WHERE id=?', [sourceId], tx))[0];
  if (!lead) throw new OperationsError('Application not found', 404);
  const row = (await query('SELECT * FROM admin_operations WHERE id=?', [id], tx))[0];
  const current = parse(row?.payload);
  const home = source.kind === 'home-loans' && await exists('home_loan_workflow')
    ? (await query('SELECT * FROM home_loan_workflow WHERE lead_id=?', [sourceId], tx))[0] : null;
  const stage = source.kind === 'home-loans' ? homeMap[home?.stage ?? 'new'] : current.stage;
  const owner = String(lead.phone_number ?? lead.phoneNumber ?? parse(lead.payload).phoneNumber ?? '');
  const vehicleCondition = String(lead.vehicleCondition ?? lead.vehicle_condition ?? parse(lead.payload).vehicleCondition ?? '');
  return { source, lead, current, version: row?.version ?? 0, homeVersion: home?.version ?? 0, eligible: payoutEligible(source.kind, stage), testAccount: isReviewPhone(owner), applicant: phoneKey(owner), vehicleCondition };
}
export type PayoutUpdate = {
  version: number; homeVersion?: number;
  /** Manual entry (Credit Cards, legacy clients): both amounts. */
  customerAmount?: string; paisamartAmount?: string;
  /** Rule-based entry: the server recomputes both amounts from these inputs and the current rates. */
  calculation?: PayoutCalculationInput;
  payeePhone?: string;
};
export async function updatePayout(id: string, input: PayoutUpdate, actor: Actor) {
  if (!['admin', 'ops'].includes(actor.role)) throw new OperationsError('Only admin and operations staff may edit payout amounts', 403);
  if (url) throw new OperationsError('Payout entry requires the configured SQLite deployment', 503);
  await migrate();
  const manualAmounts = input.customerAmount !== undefined || input.paisamartAmount !== undefined;
  if (input.calculation && manualAmounts) throw new OperationsError('Send either the calculation inputs or both manual amounts, not both');
  if (!input.calculation && (input.customerAmount === undefined || input.paisamartAmount === undefined)) throw new OperationsError('Enter both payout amounts or the calculation inputs');
  const manual = input.calculation ? null : { customerAmount: currencyAmount(input.customerAmount!), paisamartAmount: currencyAmount(input.paisamartAmount!) };
  const payeePhone = input.payeePhone ? normalizePayeePhone(input.payeePhone) : null;
  if (input.payeePhone && !payeePhone) throw new OperationsError('Enter a valid 10-digit partner mobile number');
  return transaction(async tx => {
    const context = await payoutContext(id, tx);
    if (context.source.kind === 'home-loans' && input.homeVersion !== context.homeVersion) throw new OperationsError('Home pipeline changed. Refresh and review again.', 409);
    if (context.version !== input.version) throw new OperationsError('Application changed. Refresh and reopen the payout editor.', 409);
    if (context.testAccount) throw new OperationsError('Payouts are not available for the Play review test account', 403);
    if (!context.eligible) throw new OperationsError('Payout amounts require the product milestone (Disbursed, Account Activation, Card Activation or Policy Issued)');
    const kind = context.source.kind;
    if (isInsuranceProduct(kind)) {
      // Insurance Act s.41: no rebate to the policyholder. The payee is always the referring partner.
      if (!payeePhone) throw new OperationsError("Insurance payouts go only to the referring partner. Enter the partner's mobile number.");
      if (payeePhone === context.applicant) throw new OperationsError("The partner's mobile number must differ from the policyholder's.");
    }
    let amounts = manual;
    let calculation: StoredCalculation | undefined;
    if (input.calculation) {
      if (!isPayoutProduct(kind)) throw new OperationsError('This product has no payout rule');
      const config = await payoutConfig(tx);
      let vehicleCondition = input.calculation.vehicleCondition;
      const recorded = context.vehicleCondition;
      if (kind === 'vehicle-loans' && (recorded === 'New Vehicle' || recorded === 'Used Vehicle')) {
        if (vehicleCondition && vehicleCondition !== recorded) throw new OperationsError('The vehicle condition must match the application (' + recorded + ')');
        vehicleCondition = recorded;
      }
      const inputs: PayoutCalculationInput = { ...input.calculation, ...(vehicleCondition ? { vehicleCondition } : {}) };
      const result = rule(() => calculatePayout(kind, inputs, config.rules));
      amounts = { customerAmount: formatPaise(result.customerPaise), paisamartAmount: formatPaise(result.paisamartPaise) };
      calculation = { ...result, inputs, configVersion: config.version };
    }
    const previous = context.current.payout as EligiblePayout | undefined;
    const payout: EligiblePayout = {
      ...amounts!, currency: 'INR', revision: (previous?.revision ?? 0) + 1, editedBy: actor.id, editedAt: new Date().toISOString(),
      homeVersion: context.homeVersion, approvals: {}, ...(payeePhone ? { payeePhone } : {}), ...(calculation ? { calculation } : {}),
    };
    // A new amount needs new approvals, so any TDS bound to the old approvals no longer applies (manual entries stay).
    let finance = context.current.finance ? unbindTds(context.current.finance as PayoutFinance) : undefined;
    // A manual TDS larger than the new payout no longer fits: fall back to the automatic value.
    if (finance?.tdsManual && typeof finance.tdsAmount === 'string' && parseRupees(finance.tdsAmount) > parseRupees(payout.customerAmount))
      finance = { ...finance, tdsAmount: undefined, tdsManual: false };
    await query('INSERT INTO admin_operations(id,version,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,payload=excluded.payload',
      [id, context.version + 1, JSON.stringify({ ...context.current, payout, ...(finance ? { finance } : {}), updatedAt: payout.editedAt })], tx);
    await audit(actor, 'payout_amount_edit', id, { before: previous ?? null, after: payout, fromVersion: context.version, toVersion: context.version + 1, approvalsInvalidated: Object.keys(previous?.approvals ?? {}) }, tx);
    return { version: context.version + 1 };
  });
}
export async function approvePayout(id: string, version: number, actor: Actor, homeVersion?: number) {
  if (!['executive', 'manager'].includes(actor.role)) throw new OperationsError('Executive or manager approval permission required', 403);
  if (url) throw new OperationsError('Payout approval requires the configured SQLite deployment', 503);
  await migrate();
  return transaction(async tx => {
    const context = await payoutContext(id, tx);
    if (context.source.kind === 'home-loans' && homeVersion !== context.homeVersion) throw new OperationsError('Home pipeline changed. Refresh and review again.', 409);
    if (context.version !== version) throw new OperationsError('Application changed. Refresh and review the amounts again.', 409);
    const payout = context.current.payout as EligiblePayout | undefined;
    if (context.testAccount) throw new OperationsError('Payouts are not available for the Play review test account', 403);
    if (!context.eligible || !payout) throw new OperationsError('Save eligible payout amounts before approval');
    const role = actor.role as PayoutApprovalRole;
    if (payout.editedBy === actor.id) throw new OperationsError('The amount editor cannot approve their own entry', 403);
    // A Home pipeline edit has its own version; prior approvals must not survive it.
    const approvals = payout.homeVersion === context.homeVersion ? { ...payout.approvals } : {};
    if (approvals[role]) throw new OperationsError('This role has already approved the current amounts', 409);
    if (Object.values(approvals).some(a => a?.actorId === actor.id)) throw new OperationsError('Two different staff members must approve', 403);
    const approval = { actorId: actor.id, email: actor.email, at: new Date().toISOString(), revision: payout.revision };
    const next = { ...payout, homeVersion: context.homeVersion, approvals: { ...approvals, [role]: approval } };
    // Final approval: the binding TDS is computed here, in the same transaction that writes the ledger row,
    // because the payee's financial-year total depends on what else has been approved meanwhile.
    let finance = context.current.finance as PayoutFinance | undefined;
    if (await validPair(next.approvals, next.revision, tx))
      finance = await bindTds({
        entityId: id, kind: 'payout', payee: payeeOf(context.source.kind, next, context.applicant), payoutPaise: parseRupees(next.customerAmount),
        revision: next.revision, approvalKey: approvalKey(next.approvals), at: approval.at, finance, tx,
      });
    await query('UPDATE admin_operations SET version=?,payload=? WHERE id=?', [version + 1, JSON.stringify({ ...context.current, payout: next, ...(finance ? { finance } : {}), updatedAt: approval.at }), id], tx);
    await audit(actor, 'payout_approval', id, { role, revision: payout.revision, customerAmount: payout.customerAmount, paisamartAmount: payout.paisamartAmount, fromVersion: version, toVersion: version + 1 }, tx);
    return { version: version + 1 };
  });
}
async function customerPayout(context: Awaited<ReturnType<typeof payoutContext>>) {
  const payout = context.current.payout as EligiblePayout | undefined;
  if (context.testAccount || !context.eligible || !payout || payout.homeVersion !== context.homeVersion) return null;
  const e = payout.approvals.executive, m = payout.approvals.manager;
  if (!e || !m || e.actorId === m.actorId || e.revision !== payout.revision || m.revision !== payout.revision) return null;
  for (const [role, approval] of [['executive', e], ['manager', m]] as const) {
    const staff = (await query('SELECT role,active FROM admin_staff WHERE id=?', [approval.actorId]))[0];
    if (!staff?.active || staff.role !== role) return null;
  }
  return { customerAmount: payout.customerAmount, currency: payout.currency };
}
// Called only after validating the signed customer's phone. Never use client-supplied ownership.
export async function customerEligiblePayouts(phone: string) {
  await migrate();
  if (url) throw new OperationsError('Payout details require the configured SQLite deployment', 503);
  const result: { referenceNumber: string; productType: string; customerAmount: string; currency: string; customerRatePercent?: string }[] = [];
  if (isReviewPhone(phone)) return result; // the Play review account never has payouts
  const me = phoneKey(phone);
  const metadata = new Map((await query('SELECT id,payload FROM admin_operations')).map(r => [r.id, parse(r.payload)]));
  for (const source of sources.filter(s => isPayoutProduct(s.kind))) {
    if (!await exists(source.table)) continue;
    for (const lead of await query('SELECT * FROM ' + source.table)) {
      const payload = parse(lead.payload);
      const owner = String(lead.phone_number ?? lead.phoneNumber ?? payload.phoneNumber ?? '');
      const referenceNumber = source.prefix + '-' + lead.id;
      const payout = metadata.get(referenceNumber)?.payout as EligiblePayout | undefined;
      // The payee is the recorded partner; otherwise the applicant (loans and cards). Insurance never pays the policyholder.
      if (!me || payeeOf(source.kind, payout, owner) !== me) continue;
      const visible = await customerPayout(await payoutContext(referenceNumber));
      const rate = payout?.calculation?.customerBps;
      if (visible) result.push({ referenceNumber, productType: source.kind, ...visible, ...(typeof rate === 'number' ? { customerRatePercent: formatBps(rate) } : {}) });
    }
  }
  for (const bonus of await query('SELECT * FROM referral_bonuses WHERE referrer_phone=? ORDER BY created_at', [me])) {
    const p = parse(bonus.payload);
    if (await validPair(p.approvals, p.revision))
      result.push({ referenceNumber: 'REF-' + String(bonus.id).slice(0, 8).toUpperCase(), productType: 'referral-bonus', customerAmount: formatPaise(Number(bonus.amount_paise)), currency: 'INR' });
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Payout rates (admin-editable), TDS ledger, finance fields and referral bonuses (December 2026).
// ---------------------------------------------------------------------------------------------
const PAYOUT_CONFIG_KEY = 'payout-rules';
export async function payoutConfig(tx?: any): Promise<{ rules: PayoutConfig; version: number; updatedBy: string | null; updatedAt: string | null; isDefault: boolean }> {
  await migrate();
  const row = (await query('SELECT * FROM admin_payout_config WHERE key=?', [PAYOUT_CONFIG_KEY], tx))[0];
  if (!row) return { rules: structuredClone(DEFAULT_PAYOUT_CONFIG), version: 0, updatedBy: null, updatedAt: null, isDefault: true };
  return { rules: rule(() => validatePayoutConfig(parse(row.payload))), version: Number(row.version), updatedBy: row.updated_by ?? null, updatedAt: row.updated_at ?? null, isDefault: false };
}
export async function savePayoutConfig(input: { version: number; rules: unknown }, actor: Actor) {
  if (actor.role !== 'admin') throw new OperationsError('Administrator access required', 403);
  const rules = rule(() => validatePayoutConfig(input.rules));
  return transaction(async tx => {
    const current = await payoutConfig(tx);
    if (current.version !== input.version) throw new OperationsError('Payout rates changed. Refresh first.', 409);
    const at = new Date().toISOString();
    await query('INSERT INTO admin_payout_config(key,version,payload,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET version=excluded.version,payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at',
      [PAYOUT_CONFIG_KEY, current.version + 1, JSON.stringify(rules), actor.email, at], tx);
    await audit(actor, 'payout_config_update', PAYOUT_CONFIG_KEY, { before: current.rules, after: rules, fromVersion: current.version, toVersion: current.version + 1 }, tx);
    return { version: current.version + 1 };
  });
}

type LedgerRow = { id: string; payee_phone: string; fy: string; entity_id: string; kind: string; revision: number; approval_key: string; gross_paise: number; tds_paise: number };
/** A ledger row counts only while the approval pair it was written for is still valid (edits, stage changes and access changes end it). */
async function ledgerEntryValid(row: LedgerRow, tx?: any): Promise<boolean> {
  if (row.kind === 'referral') {
    const bonus = (await query('SELECT payload FROM referral_bonuses WHERE id=?', [row.entity_id], tx))[0];
    const p = parse(bonus?.payload);
    return !!bonus && p.revision === Number(row.revision) && approvalKey(p.approvals) === row.approval_key && await validPair(p.approvals, p.revision, tx);
  }
  const context = await payoutContext(row.entity_id, tx).catch(() => null);
  const payout = context?.current.payout as EligiblePayout | undefined;
  if (!context || !payout || payout.revision !== Number(row.revision) || approvalKey(payout.approvals) !== row.approval_key) return false;
  return (await customerPayout(context)) !== null;
}
/** Running financial-year total for one payee: only Executive + Manager approved payouts and bonuses. */
async function payeeYearTotals(payee: string, fy: string, tx: any): Promise<{ grossPaise: number; tdsPaise: number }> {
  let grossPaise = 0, tdsPaise = 0;
  for (const row of await query('SELECT * FROM payout_tds_ledger WHERE payee_phone=? AND fy=? AND reversed_at IS NULL', [payee, fy], tx) as LedgerRow[]) {
    if (await ledgerEntryValid(row, tx)) { grossPaise += Number(row.gross_paise); tdsPaise += Number(row.tds_paise); }
    else await query("UPDATE payout_tds_ledger SET reversed_at=?, reversal_reason='approval_no_longer_valid' WHERE id=?", [new Date().toISOString(), row.id], tx);
  }
  return { grossPaise, tdsPaise };
}
async function bindTds(o: { entityId: string; kind: 'payout' | 'referral'; payee: string; payoutPaise: number; revision: number; approvalKey: string; at: string; finance?: PayoutFinance; tx: any }): Promise<PayoutFinance> {
  const config = (await payoutConfig(o.tx)).rules;
  const fy = financialYear(o.at);
  // Earlier approval rounds of the same payout never count twice.
  await query("UPDATE payout_tds_ledger SET reversed_at=?, reversal_reason='superseded' WHERE entity_id=? AND reversed_at IS NULL", [o.at, o.entityId], o.tx);
  const prior = await payeeYearTotals(o.payee, fy, o.tx);
  const panStatus = panStatuses([o.payee]).get(o.payee) ?? 'missing';
  const auto = calculateTds({ payoutPaise: o.payoutPaise, priorFyGrossPaise: prior.grossPaise, priorFyTdsPaise: prior.tdsPaise, panOnFile: panStatus === 'on_file', tds: config.tds });
  const manual = o.finance?.tdsManual === true && typeof o.finance.tdsAmount === 'string';
  const tdsPaise = manual ? parseRupees(o.finance!.tdsAmount!) : auto.tdsPaise;
  const ledgerId = crypto.randomUUID();
  await query('INSERT INTO payout_tds_ledger (id,payee_phone,fy,entity_id,kind,revision,approval_key,gross_paise,tds_paise,rate_bps,pan_status,tds_manual,approved_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [ledgerId, o.payee, fy, o.entityId, o.kind, o.revision, o.approvalKey, o.payoutPaise, tdsPaise, auto.rateBps, panStatus, manual ? 1 : 0, o.at], o.tx);
  return {
    ...(o.finance ?? {}), tdsAmount: formatPaise(tdsPaise), tdsManual: manual,
    tdsBound: { ledgerId, approvalKey: o.approvalKey, fy, rateBps: auto.rateBps, panStatus, autoTdsPaise: auto.tdsPaise, fyTotalPaise: auto.fyTotalPaise, at: o.at },
  };
}
function unbindTds(finance: PayoutFinance): PayoutFinance {
  const { tdsBound, ...rest } = finance;
  return tdsBound && !rest.tdsManual ? { ...rest, tdsAmount: undefined } : rest;
}

type FinanceContext = { config: PayoutConfig; fy: string; pans: Map<string, PanStatus>; totals: Map<string, { gross: number; tds: number }> };
/** Read-side context for TDS previews (no writes): current FY totals of still-approved ledger rows, and PAN status. */
async function financeContext(payees: string[], metadata: Map<string, any>): Promise<FinanceContext> {
  const config = (await payoutConfig()).rules;
  const fy = financialYear(new Date());
  const totals = new Map<string, { gross: number; tds: number }>();
  const bonuses = new Map((await query('SELECT id,payload FROM referral_bonuses')).map(r => [r.id, parse(r.payload)]));
  for (const row of await query('SELECT * FROM payout_tds_ledger WHERE fy=? AND reversed_at IS NULL', [fy]) as LedgerRow[]) {
    const approvals = row.kind === 'referral' ? bonuses.get(row.entity_id)?.approvals : metadata.get(row.entity_id)?.payout?.approvals;
    if (approvalKey(approvals) !== row.approval_key) continue;
    const t = totals.get(row.payee_phone) ?? { gross: 0, tds: 0 };
    totals.set(row.payee_phone, { gross: t.gross + Number(row.gross_paise), tds: t.tds + Number(row.tds_paise) });
  }
  return { config, fy, totals, pans: panStatuses(payees.filter(Boolean)) };
}
const money = (paise: number | null) => (paise === null ? null : formatPaise(paise));
/** Admin view of commission received, Paisa-Mart revenue, TDS and net payable. Null means "not entered", never zero. */
function financeView(op: any, payee: string, payout: EligiblePayout | null | undefined, ctx: FinanceContext) {
  const f: PayoutFinance = op.finance ?? {};
  const partnerPaise = payout ? parseRupees(payout.customerAmount) : null;
  const commission = typeof f.commissionReceived === 'string' ? f.commissionReceived : null;
  const autoRevenue = paisamartRevenuePaise(commission === null ? null : parseRupees(commission), partnerPaise);
  const paisamartRevenue = f.paisamartRevenueManual && typeof f.paisamartRevenue === 'string'
    ? { value: f.paisamartRevenue, manual: true } : { value: money(autoRevenue), manual: false };
  const bound = !!payout && !!f.tdsBound && f.tdsBound.approvalKey === approvalKey(payout.approvals) && approvalKey(payout.approvals) !== '';
  let tds: { value: string | null; manual: boolean; bound: boolean; rate: string | null; panStatus: PanStatus | null; fy: string | null };
  if (partnerPaise === null) tds = { value: null, manual: false, bound: false, rate: null, panStatus: null, fy: null };
  else if (bound) tds = { value: f.tdsAmount ?? null, manual: !!f.tdsManual, bound: true, rate: formatBps(f.tdsBound!.rateBps), panStatus: f.tdsBound!.panStatus, fy: f.tdsBound!.fy };
  else {
    const panStatus = payee ? ctx.pans.get(payee) ?? 'missing' : 'missing';
    const prior = ctx.totals.get(payee) ?? { gross: 0, tds: 0 };
    const preview = calculateTds({ payoutPaise: partnerPaise, priorFyGrossPaise: prior.gross, priorFyTdsPaise: prior.tds, panOnFile: panStatus === 'on_file', tds: ctx.config.tds });
    const manual = f.tdsManual === true && typeof f.tdsAmount === 'string';
    tds = { value: manual ? f.tdsAmount! : formatPaise(preview.tdsPaise), manual, bound: false, rate: formatBps(preview.rateBps), panStatus, fy: ctx.fy };
  }
  const netPayable = f.netPayableManual && typeof f.netPayable === 'string'
    ? { value: f.netPayable, manual: true }
    : { value: partnerPaise === null || tds.value === null ? null : formatPaise(partnerPaise - parseRupees(tds.value)), manual: false };
  const suggested = payout?.calculation?.commissionPaise;
  return { commissionReceived: commission, commissionSuggested: typeof suggested === 'number' ? formatPaise(suggested) : null, paisamartRevenue, tds, netPayable, payeePhone: payee || null };
}

export type FinanceUpdate = { version: number; commissionReceived?: string | null; paisamartRevenue?: string | null; tdsAmount?: string | null; netPayable?: string | null };
/** Commission received, Paisa-Mart revenue, TDS and net payable: auto-filled, admin-editable, no dual approval. */
export async function updateFinance(id: string, input: FinanceUpdate, actor: Actor) {
  if (!['admin', 'ops'].includes(actor.role)) throw new OperationsError('Only admin and operations staff may edit finance fields', 403);
  if (url) throw new OperationsError('Finance entry requires the configured SQLite deployment', 503);
  await migrate();
  const amount = (value: string, label: string) => formatPaise(rule(() => parseRupees(value, label)));
  const commission = input.commissionReceived == null ? input.commissionReceived : amount(input.commissionReceived, 'Commission received');
  const revenue = input.paisamartRevenue == null ? input.paisamartRevenue : formatPaise(rule(() => parseSignedRupees(input.paisamartRevenue!, 'Paisa-Mart revenue')));
  const tds = input.tdsAmount == null ? input.tdsAmount : amount(input.tdsAmount, 'TDS');
  const net = input.netPayable == null ? input.netPayable : amount(input.netPayable, 'Net payable');
  return transaction(async tx => {
    const context = await payoutContext(id, tx);
    if (context.version !== input.version) throw new OperationsError('Application changed. Refresh and try again.', 409);
    if (context.testAccount) throw new OperationsError('Finance fields are not available for the Play review test account', 403);
    const payout = context.current.payout as EligiblePayout | undefined;
    const before: PayoutFinance = context.current.finance ?? {};
    const next: PayoutFinance = { ...before };
    if (commission !== undefined) next.commissionReceived = commission;
    if (revenue !== undefined) { next.paisamartRevenue = revenue ?? undefined; next.paisamartRevenueManual = revenue !== null; }
    if (net !== undefined) { next.netPayable = net ?? undefined; next.netPayableManual = net !== null; }
    const bound = payout && before.tdsBound && before.tdsBound.approvalKey === approvalKey(payout.approvals) ? before.tdsBound : undefined;
    if (tds !== undefined) {
      if (tds !== null) {
        if (!payout) throw new OperationsError('Save the payout before entering TDS');
        if (parseRupees(tds) > parseRupees(payout.customerAmount)) throw new OperationsError('TDS cannot exceed the payout');
      }
      next.tdsManual = tds !== null;
      next.tdsAmount = tds ?? (bound ? formatPaise(bound.autoTdsPaise) : undefined);
      // Once bound at final approval, the ledger keeps the value actually withheld and whether it was entered by hand.
      if (bound) await query('UPDATE payout_tds_ledger SET tds_paise=?, tds_manual=? WHERE id=? AND reversed_at IS NULL', [parseRupees(next.tdsAmount!), tds !== null ? 1 : 0, bound.ledgerId], tx);
    }
    const at = new Date().toISOString();
    next.editedBy = actor.id; next.editedAt = at;
    await query('INSERT INTO admin_operations(id,version,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,payload=excluded.payload',
      [id, context.version + 1, JSON.stringify({ ...context.current, finance: next, updatedAt: at })], tx);
    const pick = (f: PayoutFinance) => ({ commissionReceived: f.commissionReceived ?? null, paisamartRevenue: f.paisamartRevenueManual ? f.paisamartRevenue : null, tdsAmount: f.tdsManual ? f.tdsAmount : null, netPayable: f.netPayableManual ? f.netPayable : null });
    await audit(actor, 'payout_finance_update', id, { fields: Object.keys(input).filter(k => k !== 'version'), before: pick(before), after: pick(next), ledgerUpdated: !!bound && tds !== undefined, fromVersion: context.version, toVersion: context.version + 1 }, tx);
    return { version: context.version + 1 };
  });
}

// Referral bonus: ₹500 (configurable) to the referrer after the referee's first Disbursed loan or first Card Activation.
// Insurance never qualifies. Uses the same Executive + Manager approval rules and counts toward the TDS ledger.
const SYSTEM_ACTOR: Actor = { id: 'system', email: 'system', role: 'admin' };
export async function referralOverview() {
  await migrate();
  const config = (await payoutConfig()).rules;
  const links = await query('SELECT referee_phone AS "refereePhone", referrer_phone AS "referrerPhone", created_by AS "createdBy", created_at AS "createdAt" FROM referral_links ORDER BY created_at DESC');
  const bonuses: Record<string, unknown>[] = [];
  for (const b of await query('SELECT * FROM referral_bonuses ORDER BY created_at DESC')) {
    const p = parse(b.payload);
    bonuses.push({
      id: b.id, referrerPhone: b.referrer_phone, refereePhone: b.referee_phone, applicationId: b.application_id, fy: b.fy,
      amount: formatPaise(Number(b.amount_paise)), version: Number(b.version), editedBy: p.editedBy ?? null, approvals: p.approvals ?? {},
      status: (await validPair(p.approvals, p.revision)) ? 'approved' : 'pending', tdsAmount: p.tds?.tdsAmount ?? null, createdAt: b.created_at,
    });
  }
  return { links, bonuses, bonusAmount: formatPaise(config.referral.bonusPaise), yearlyCap: config.referral.yearlyCap };
}
export async function saveReferralLink(input: { refereePhone: string; referrerPhone: string }, actor: Actor) {
  if (!['admin', 'ops'].includes(actor.role)) throw new OperationsError('Only admin and operations staff may record referrals', 403);
  if (url) throw new OperationsError('Referrals require the configured SQLite deployment', 503);
  await migrate();
  const referee = normalizePayeePhone(input.refereePhone), referrer = normalizePayeePhone(input.referrerPhone);
  if (!referee || !referrer) throw new OperationsError('Enter valid 10-digit mobile numbers for the referee and the referrer');
  if (referee === referrer) throw new OperationsError('A customer cannot refer themselves');
  if (isReviewPhone(referee) || isReviewPhone(referrer)) throw new OperationsError('Referrals are not available for the Play review test account', 403);
  return transaction(async tx => {
    if ((await query('SELECT id FROM referral_bonuses WHERE referee_phone=?', [referee], tx)).length) throw new OperationsError('A referral bonus already exists for this referee', 409);
    const at = new Date().toISOString();
    await query('INSERT INTO referral_links(referee_phone,referrer_phone,created_by,created_at) VALUES(?,?,?,?) ON CONFLICT(referee_phone) DO UPDATE SET referrer_phone=excluded.referrer_phone,created_by=excluded.created_by,created_at=excluded.created_at',
      [referee, referrer, actor.email, at], tx);
    await audit(actor, 'referral_link_saved', 'referral:' + referee, { referrer }, tx);
    return { refereePhone: referee };
  });
}
export async function createReferralBonus(input: { refereePhone: string }, actor: Actor) {
  if (!['admin', 'ops'].includes(actor.role)) throw new OperationsError('Only admin and operations staff may create referral bonuses', 403);
  if (url) throw new OperationsError('Referrals require the configured SQLite deployment', 503);
  await migrate();
  const referee = normalizePayeePhone(input.refereePhone);
  if (!referee) throw new OperationsError('Enter a valid 10-digit referee mobile number');
  // The referee's first qualifying application: Disbursed loan or Card Activation (insurance excluded).
  const qualifying = (await applications(SYSTEM_ACTOR)).data
    .filter(r => !r.testAccount && REFERRAL_QUALIFYING[r.productType] === r.stage && phoneKey(r.mobile) === referee)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return transaction(async tx => {
    const link = (await query('SELECT * FROM referral_links WHERE referee_phone=?', [referee], tx))[0];
    if (!link) throw new OperationsError('Record who referred this customer first');
    if ((await query('SELECT id FROM referral_bonuses WHERE referee_phone=?', [referee], tx)).length) throw new OperationsError('A referral bonus already exists for this referee', 409);
    if (!qualifying) throw new OperationsError('The referee has no Disbursed loan or Card Activation yet (insurance does not qualify)');
    const config = (await payoutConfig(tx)).rules;
    const at = new Date().toISOString(), fy = financialYear(at);
    const count = Number((await query('SELECT COUNT(*) AS n FROM referral_bonuses WHERE referrer_phone=? AND fy=?', [link.referrer_phone, fy], tx))[0]?.n ?? 0);
    if (!referralCapAllows(count, config.referral.yearlyCap)) throw new OperationsError('This referrer has reached the yearly cap of ' + config.referral.yearlyCap + ' referral bonuses', 409);
    const id = crypto.randomUUID();
    await query('INSERT INTO referral_bonuses(id,referrer_phone,referee_phone,application_id,fy,amount_paise,version,payload,created_by,created_at) VALUES(?,?,?,?,?,?,0,?,?,?)',
      [id, link.referrer_phone, referee, qualifying.id, fy, config.referral.bonusPaise, JSON.stringify({ revision: 1, editedBy: actor.id, approvals: {} }), actor.email, at], tx);
    await audit(actor, 'referral_bonus_created', id, { referrer: link.referrer_phone, referee, applicationId: qualifying.id, amount: formatPaise(config.referral.bonusPaise), fy }, tx);
    return { id };
  });
}
export async function approveReferralBonus(id: string, version: number, actor: Actor) {
  if (!['executive', 'manager'].includes(actor.role)) throw new OperationsError('Executive or manager approval permission required', 403);
  if (url) throw new OperationsError('Referrals require the configured SQLite deployment', 503);
  await migrate();
  return transaction(async tx => {
    const bonus = (await query('SELECT * FROM referral_bonuses WHERE id=?', [id], tx))[0];
    if (!bonus) throw new OperationsError('Referral bonus not found', 404);
    if (Number(bonus.version) !== version) throw new OperationsError('Referral bonus changed. Refresh and review again.', 409);
    const p = parse(bonus.payload);
    const role = actor.role as PayoutApprovalRole;
    const approvals: PayoutApprovals = { ...(p.approvals ?? {}) };
    if (p.editedBy === actor.id) throw new OperationsError('The bonus creator cannot approve it', 403);
    if (approvals[role]) throw new OperationsError('This role has already approved this bonus', 409);
    if (Object.values(approvals).some(a => a?.actorId === actor.id)) throw new OperationsError('Two different staff members must approve', 403);
    const at = new Date().toISOString();
    const next = { ...p, approvals: { ...approvals, [role]: { actorId: actor.id, email: actor.email, at, revision: p.revision } } };
    if (await validPair(next.approvals, next.revision, tx)) {
      const config = (await payoutConfig(tx)).rules, fy = financialYear(at);
      let approved = 0;
      for (const other of await query('SELECT * FROM referral_bonuses WHERE referrer_phone=? AND fy=? AND id<>?', [bonus.referrer_phone, fy, id], tx)) {
        const op = parse(other.payload);
        if (await validPair(op.approvals, op.revision, tx)) approved++;
      }
      if (!referralCapAllows(approved, config.referral.yearlyCap)) throw new OperationsError('This referrer has reached the yearly cap of ' + config.referral.yearlyCap + ' referral bonuses', 409);
      const bound = await bindTds({ entityId: id, kind: 'referral', payee: bonus.referrer_phone, payoutPaise: Number(bonus.amount_paise), revision: next.revision, approvalKey: approvalKey(next.approvals), at, tx });
      next.tds = { tdsAmount: bound.tdsAmount, ledgerId: bound.tdsBound!.ledgerId, fy: bound.tdsBound!.fy, rateBps: bound.tdsBound!.rateBps, panStatus: bound.tdsBound!.panStatus };
    }
    await query('UPDATE referral_bonuses SET version=?, payload=? WHERE id=?', [version + 1, JSON.stringify(next), id], tx);
    await audit(actor, 'referral_bonus_approval', id, { role, fromVersion: version, toVersion: version + 1 }, tx);
    return { version: version + 1 };
  });
}
export type CustomerApplication = { referenceNumber: string; productType: string; stage: string; createdAt: string; updatedAt: string; details: Record<string, string> };
// Lists the signed-in customer's own submissions with the current admin-processed stage.
// Ownership comes only from the verified token phone. Internal notes, owners, provider
// evidence, payout state and staff identities are never returned.
// Only fields the customer entered; staff-assigned provider and internal data are excluded.
function customerDetails(lead: any, payload: any): Record<string, string> {
  const fields: [string, string, string?][] = [
    ['Name', 'fullName', 'full_name'], ['Loan type', 'loanType', 'loan_type'], ['Loan amount required', 'loanAmountRequired', 'loan_amount_required'],
    ['Selected provider', 'provider'], ['Product', 'productName'], ['Vehicle condition', 'vehicleCondition', 'vehicle_condition'],
    ['Vehicle type', 'vehicleType', 'vehicle_type'], ['Selected insurer', 'selectedLifeInsurer', 'selected_life_insurer'], ['Policy type', 'policyType', 'policy_type'],
    ['City', 'city'],
  ];
  const out: Record<string, string> = {};
  for (const [label, camel, snake] of fields) {
    const value = lead[camel] ?? (snake ? lead[snake] : undefined) ?? payload[camel];
    if (value !== undefined && value !== null && String(value).trim() !== '') out[label] = String(value);
  }
  return out;
}
export async function customerApplications(phone: string): Promise<CustomerApplication[]> {
  await migrate();
  await initializeServiceApplications();
  const metadata = new Map((await query('SELECT * FROM admin_operations')).map(r => [r.id, parse(r.payload)]));
  const workflows = (await exists('home_loan_workflow'))
    ? new Map((await query('SELECT * FROM home_loan_workflow')).map(r => [String(r.lead_id), r])) : new Map();
  const result: CustomerApplication[] = [];
  for (const source of sources) {
    if ((process.env[source.env] ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL) !== url) continue;
    if (!(await exists(source.table))) continue;
    for (const lead of await query('SELECT * FROM ' + source.table)) {
      const payload = parse(lead.payload);
      const owner = String(lead.phone_number ?? lead.phoneNumber ?? payload.phoneNumber ?? '');
      if (owner !== phone && owner !== '+91' + phone) continue;
      const referenceNumber = source.prefix + '-' + lead.id;
      const op = metadata.get(referenceNumber) ?? {};
      const workflow = source.kind === 'home-loans' ? workflows.get(String(lead.id)) : undefined;
      const createdAt = new Date(lead.created_at ?? lead.createdAt ?? payload.createdAt).toISOString();
      const changes = source.kind === 'home-loans'
        ? parse(workflow?.history ?? '[]').map((h: any) => h.at)
        : (op.history ?? []).map((h: any) => h.changedAt);
      const updatedAt = new Date(Math.max(Date.parse(createdAt), ...changes.map((v: any) => Date.parse(v)).filter(Number.isFinite))).toISOString();
      result.push({
        referenceNumber,
        productType: source.kind,
        stage: source.kind === 'home-loans' ? homeMap[workflow?.stage ?? 'new'] ?? 'new' : op.stage ?? 'new',
        createdAt,
        updatedAt,
        details: customerDetails(lead, payload),
      });
    }
  }
  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.referenceNumber.localeCompare(b.referenceNumber));
}
