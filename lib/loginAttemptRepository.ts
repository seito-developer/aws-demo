import { createHash } from "node:crypto";
import { recordLoginAttempt, type LoginAttemptState } from "@app/core";
import type { ServerAdmin } from "./serverAdmin";

export type AdminDb = Pick<ServerAdmin, "from">;

const MAX_ATTEMPTS = 5;

/** SHA-256 (hex) of the lowercased email. The plain address is never stored. */
export function hashEmail(email: string): string {
  return createHash("sha256").update(email.toLowerCase()).digest("hex");
}

export type LoginAttemptRepository = {
  /** True while the address is locked. Reads only. */
  isLocked(email: string, nowMs: number): Promise<boolean>;
  /** Records one password-step result (version-checked). `rejected` means the address was locked. */
  record(email: string, nowMs: number, success: boolean): Promise<{ rejected: boolean }>;
};

type Row = { failures: number[]; locked_until: number; version: number };

function toState(row: Row | null): LoginAttemptState {
  if (!row) return { failures: [] };
  return row.locked_until > 0 ? { failures: row.failures, lockedUntil: row.locked_until } : { failures: row.failures };
}

export function createLoginAttemptRepository(db: AdminDb): LoginAttemptRepository {
  async function read(hash: string): Promise<Row | null> {
    const { data, error } = await db.from("login_attempts").select("failures, locked_until, version").eq("email_hash", hash).maybeSingle();
    if (error) throw new Error(`login_attempts read failed: ${error.message}`);
    return (data as Row | null) ?? null;
  }

  return {
    async isLocked(email, nowMs) {
      const state = toState(await read(hashEmail(email)));
      return state.lockedUntil !== undefined && nowMs < state.lockedUntil;
    },

    async record(email, nowMs, success) {
      const hash = hashEmail(email);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const row = await read(hash);
        const { state, rejected } = recordLoginAttempt(toState(row), nowMs, success);
        if (rejected) return { rejected: true };
        // Expired failures are dropped here, on the next write to the same key.
        const values = { failures: state.failures, locked_until: state.lockedUntil ?? 0 };
        if (!row) {
          const { error } = await db.from("login_attempts").insert({ email_hash: hash, ...values, version: 0 });
          if (!error) return { rejected: false };
          if (error.code !== "23505") throw new Error(`login_attempts insert failed: ${error.message}`);
        } else {
          const { data, error } = await db
            .from("login_attempts")
            .update({ ...values, version: row.version + 1 })
            .eq("email_hash", hash)
            .eq("version", row.version)
            .select("version");
          if (error) throw new Error(`login_attempts update failed: ${error.message}`);
          if (data && data.length > 0) return { rejected: false };
        }
        // Lost a race: read again and retry.
      }
      throw new Error("login_attempts update conflict: too many retries");
    },
  };
}
