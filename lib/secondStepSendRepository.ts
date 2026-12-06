import { hashEmail, type AdminDb } from "./loginAttemptRepository";

export type SecondStepSendRepository = {
  /** Last time a verification code was sent to this address (ms), or undefined. */
  getLastSentAt(email: string): Promise<number | undefined>;
  /** Idempotent upsert of the last send time. */
  markSent(email: string, nowMs: number): Promise<void>;
};

export function createSecondStepSendRepository(db: AdminDb): SecondStepSendRepository {
  return {
    async getLastSentAt(email) {
      const { data, error } = await db.from("second_step_sends").select("last_sent_at").eq("email_hash", hashEmail(email)).maybeSingle();
      if (error) throw new Error(`second_step_sends read failed: ${error.message}`);
      return data ? Number((data as { last_sent_at: number }).last_sent_at) : undefined;
    },
    async markSent(email, nowMs) {
      const { error } = await db
        .from("second_step_sends")
        .upsert({ email_hash: hashEmail(email), last_sent_at: nowMs }, { onConflict: "email_hash" });
      if (error) throw new Error(`second_step_sends upsert failed: ${error.message}`);
    },
  };
}
