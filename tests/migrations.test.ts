import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "..", "migrations");

// Strip comments and collapse whitespace so checks do not depend on formatting.
const norm = (s: string): string =>
  s.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();

const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const read = (name: string): string => norm(readFileSync(join(dir, name), "utf8"));
const all = files.map(read).join(" ");

const statements = (sql: string): string[] => sql.split(";").map((s) => s.trim());
const policies = (sql: string, table: string): string[] =>
  statements(sql).filter((s) => s.startsWith("create policy") && s.includes(` on public.${table} `));
const grantsOn = (sql: string, table: string): string[] =>
  statements(sql).filter((s) => s.startsWith("grant ") && new RegExp(`\\bon public\\.${table}\\b`).test(s));

const enrolled =
  /exists \(select 1 from public\.user_security s where s\.user_id = \(select auth\.uid\(\)\) and s\.second_step_enrolled\)/;

describe("migration files", () => {
  it("exist in dependency order", () => {
    expect(files).toEqual([
      "20261206000001_user_security.sql",
      "20261206000002_conversations.sql",
      "20261206000003_messages.sql",
      "20261206000004_server_tables.sql",
    ]);
  });

  it("never use forbidden constructs", () => {
    expect(all).not.toMatch(/using\s*\(\s*true\s*\)/);
    expect(all).not.toMatch(/security definer/);
    expect(all).not.toMatch(/disable row level security/);
  });

  it("never grant anything to anon", () => {
    for (const g of statements(all).filter((s) => s.startsWith("grant "))) {
      expect(g).not.toMatch(/\banon\b/);
    }
  });

  it("never use bare auth.uid() in policies", () => {
    for (const p of statements(all).filter((s) => s.startsWith("create policy"))) {
      expect(p.replace(/\(select auth\.uid\(\)\)/g, "")).not.toMatch(/auth\.uid\(\)/);
    }
  });
});

describe.each([
  ["20261206000002_conversations.sql", "conversations"],
  ["20261206000003_messages.sql", "messages"],
])("%s", (file, table) => {
  const sql = read(file);

  it("grants to authenticated and enables RLS", () => {
    const g = grantsOn(sql, table);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatch(/ to authenticated$/);
    expect(sql).toContain(`alter table public.${table} enable row level security`);
  });

  it("has one owner policy per operation using (select auth.uid())", () => {
    const p = policies(sql, table);
    for (const op of ["select", "insert", "update", "delete"]) {
      const m = p.filter((s) => s.includes(` for ${op} to authenticated`));
      expect(m, `${table} ${op}`).toHaveLength(1);
      expect(m[0]).toContain("(select auth.uid()) = owner_id");
    }
    expect(p).toHaveLength(4);
  });

  it("requires enrolled 2FA in select, insert, update (using) and delete", () => {
    for (const op of ["select", "insert", "update", "delete"]) {
      const m = policies(sql, table).find((s) => s.includes(` for ${op} `));
      expect(m, `${table} ${op}`).toMatch(enrolled);
    }
  });

  it("has update with both using and with check", () => {
    const u = policies(sql, table).find((s) => s.includes(" for update "));
    expect(u).toMatch(/\busing \(/);
    expect(u).toMatch(/\bwith check \(/);
  });
});

describe("messages specifics", () => {
  const sql = read("20261206000003_messages.sql");
  it("checks the parent conversation on insert", () => {
    const i = policies(sql, "messages").find((s) => s.includes(" for insert "));
    expect(i).toContain("exists (select 1 from public.conversations c where c.id = conversation_id)");
  });
  it("has a security invoker trigger", () => {
    expect(sql).toContain("security invoker");
    expect(sql).toContain("after insert on public.messages");
  });
});

describe("user_security", () => {
  const sql = read("20261206000001_user_security.sql");
  it("grants only SELECT to authenticated", () => {
    expect(grantsOn(sql, "user_security")).toEqual(["grant select on public.user_security to authenticated"]);
  });
  it("enables RLS with a single own-row select policy", () => {
    expect(sql).toContain("alter table public.user_security enable row level security");
    const p = policies(sql, "user_security");
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("for select to authenticated");
    expect(p[0]).toContain("(select auth.uid()) = user_id");
  });
});

describe.each(["rate_limits", "login_attempts", "second_step_sends"])("server-only table %s", (table) => {
  const sql = read("20261206000004_server_tables.sql");
  it("has RLS on, no grants and no policies", () => {
    expect(sql).toContain(`create table public.${table} `);
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(grantsOn(sql, table)).toEqual([]);
    expect(policies(all, table)).toEqual([]);
  });
});
