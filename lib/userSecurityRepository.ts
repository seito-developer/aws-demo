import type { AdminDb } from "./loginAttemptRepository";

export type UserSecurityRepository = {
  /** Sets second_step_enrolled = true. Safe to call again for an enrolled user. */
  markEnrolled(userId: string, now?: Date): Promise<void>;
  isEnrolled(userId: string): Promise<boolean>;
};

export function createUserSecurityRepository(db: AdminDb): UserSecurityRepository {
  return {
    async markEnrolled(userId, now = new Date()) {
      const { error } = await db
        .from("user_security")
        .upsert({ user_id: userId, second_step_enrolled: true, updated_at: now.toISOString() }, { onConflict: "user_id" });
      if (error) throw new Error(`user_security upsert failed: ${error.message}`);
    },
    async isEnrolled(userId) {
      const { data, error } = await db.from("user_security").select("second_step_enrolled").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(`user_security read failed: ${error.message}`);
      return (data as { second_step_enrolled: boolean } | null)?.second_step_enrolled === true;
    },
  };
}
