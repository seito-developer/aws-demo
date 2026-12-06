import { RESEND_COOLDOWN_MS } from "./authConstants";

export type ResendDecision = { allowed: true } | { allowed: false; remainingSeconds: number };

// Requirement 8.15, 8.16
export function evaluateResend(
  lastSentAtMs: number | undefined,
  nowMs: number,
  cooldownMs: number = RESEND_COOLDOWN_MS,
): ResendDecision {
  if (lastSentAtMs === undefined) return { allowed: true };
  const elapsed = nowMs - lastSentAtMs;
  if (elapsed >= cooldownMs) return { allowed: true };
  return { allowed: false, remainingSeconds: Math.ceil((cooldownMs - elapsed) / 1000) };
}
