import { Database } from "bun:sqlite";

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export type PanStatus = "on_file" | "missing";

/**
 * Whether each payee (10-digit mobile number) has a correctly formatted PAN in user_profiles.panCard.
 * Read-only connection. Only the yes/no status leaves this function: the PAN value itself is never
 * returned, logged, audited or stored anywhere else. The PAN is self-declared (KYC is disabled).
 */
export function panStatuses(phones: string[]): Map<string, PanStatus> {
  const result = new Map<string, PanStatus>(phones.map((phone) => [phone, "missing"]));
  const wanted = [...new Set(phones.filter(Boolean))];
  if (!wanted.length) return result;
  let connection: Database;
  try {
    connection = new Database(process.env.USER_DB ?? process.env.TXN_DB ?? "payments.db", { readonly: true });
  } catch {
    return result;
  }
  try {
    if (!connection.query("SELECT name FROM sqlite_master WHERE type='table' AND name='user_profiles'").get()) return result;
    const rows = connection
      .query(`SELECT phoneNumber, panCard FROM user_profiles WHERE phoneNumber IN (${wanted.map(() => "?").join(",")})`)
      .all(...wanted) as { phoneNumber: string; panCard: string | null }[];
    for (const row of rows) if (PAN.test(String(row.panCard ?? "").trim().toUpperCase())) result.set(row.phoneNumber, "on_file");
  } finally {
    connection.close();
  }
  return result;
}
