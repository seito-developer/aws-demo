import { checkRate } from "@app/core";
import type { AdminDb } from "./loginAttemptRepository";

const MAX_ATTEMPTS = 5;

export type RateLimitRepository = {
  /** Applies `checkRate` to the user's stored state and saves it (version-checked). Denied requests are not recorded. */
  consume(userId: string, nowMs: number): Promise<{ allowed: boolean }>;
};

type Row = { timestamps: number[]; version: number };

export function createRateLimitRepository(db: AdminDb): RateLimitRepository {
  return {
    async consume(userId, nowMs) {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const read = await db.from("rate_limits").select("timestamps, version").eq("user_id", userId).maybeSingle();
        if (read.error) throw new Error(`rate_limits read failed: ${read.error.message}`);
        const row = (read.data as Row | null) ?? null;
        const { allowed, next } = checkRate({ timestamps: row?.timestamps ?? [] }, nowMs);
        if (!allowed) return { allowed: false };
        // Old timestamps are dropped by checkRate, so they leave the row on this write.
        if (!row) {
          const { error } = await db.from("rate_limits").insert({ user_id: userId, timestamps: next.timestamps, version: 0 });
          if (!error) return { allowed: true };
          if (error.code !== "23505") throw new Error(`rate_limits insert failed: ${error.message}`);
        } else {
          const { data, error } = await db
            .from("rate_limits")
            .update({ timestamps: next.timestamps, version: row.version + 1 })
            .eq("user_id", userId)
            .eq("version", row.version)
            .select("version");
          if (error) throw new Error(`rate_limits update failed: ${error.message}`);
          if (data && data.length > 0) return { allowed: true };
        }
      }
      throw new Error("rate_limits update conflict: too many retries");
    },
  };
}
