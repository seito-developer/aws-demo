import type { AdminDb } from "../../lib/loginAttemptRepository";

type Row = Record<string, unknown>;
type Err = { message: string; code?: string } | null;

const PK: Record<string, string> = {
  rate_limits: "user_id",
  login_attempts: "email_hash",
  second_step_sends: "email_hash",
  user_security: "user_id",
};

/** Minimal in-memory stand-in for the PostgREST calls the repositories use. */
export function createFakeAdminDb() {
  const tables: Record<string, Row[]> = {};
  const rows = (t: string): Row[] => (tables[t] ??= []);
  const hooks: { beforeUpdate?: (table: string) => void } = {};

  function builder(table: string) {
    const filters: [string, unknown][] = [];
    let op: "select" | "update" = "select";
    let patch: Row = {};
    const matches = () => rows(table).filter((r) => filters.every(([k, v]) => r[k] === v));
    const b = {
      select: (_cols?: string) => b,
      eq: (k: string, v: unknown) => (filters.push([k, v]), b),
      update: (p: Row) => ((op = "update"), (patch = p), b),
      async maybeSingle(): Promise<{ data: Row | null; error: Err }> {
        return { data: matches()[0] ?? null, error: null };
      },
      insert: async (row: Row): Promise<{ error: Err }> => {
        const pk = PK[table];
        if (rows(table).some((r) => r[pk] === row[pk])) return { error: { message: "duplicate key", code: "23505" } };
        rows(table).push({ ...row });
        return { error: null };
      },
      upsert: async (row: Row, _o?: { onConflict: string }): Promise<{ error: Err }> => {
        const pk = PK[table];
        const i = rows(table).findIndex((r) => r[pk] === row[pk]);
        if (i >= 0) rows(table)[i] = { ...rows(table)[i], ...row };
        else rows(table).push({ ...row });
        return { error: null };
      },
      then(resolve: (v: { data: Row[] | null; error: Err }) => void) {
        if (op === "update") {
          hooks.beforeUpdate?.(table);
          const hit = matches();
          hit.forEach((r) => Object.assign(r, patch));
          resolve({ data: hit.map((r) => ({ ...r })), error: null });
        } else resolve({ data: matches().map((r) => ({ ...r })), error: null });
      },
    };
    return b;
  }

  const db = { from: (t: string) => builder(t) } as unknown as AdminDb;
  return { db, tables, rows, hooks };
}
