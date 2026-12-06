import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { evaluateResend } from "../src/resend";
import {
  VERIFICATION_CODE_TTL_SECONDS,
  VERIFICATION_LINK_TTL_SECONDS,
  SECOND_STEP_MAX_WRONG_CODES,
  RESEND_COOLDOWN_MS,
} from "../src/authConstants";

describe("constants", () => {
  it("match the spec", () => {
    expect([VERIFICATION_CODE_TTL_SECONDS, VERIFICATION_LINK_TTL_SECONDS, SECOND_STEP_MAX_WRONG_CODES, RESEND_COOLDOWN_MS]).toEqual([180, 600, 5, 60000]);
  });
});

describe("evaluateResend", () => {
  // Feature: ai-chatbot, Property 19: 確認コードの再送間隔
  it("Property 19", () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: 0, max: 1_000_000_000 }), { nil: undefined }),
        fc.integer({ min: 0, max: 200_000 }),
        (t, delta) => {
          const now = (t ?? 0) + delta;
          const r = evaluateResend(t, now);
          if (t === undefined || delta >= 60000) return r.allowed === true;
          return (
            r.allowed === false &&
            r.remainingSeconds === Math.ceil((60000 - delta) / 1000) &&
            r.remainingSeconds >= 1 &&
            r.remainingSeconds <= 60
          );
        },
      ),
      { numRuns: 300 },
    );
  });
  it("boundaries", () => {
    expect(evaluateResend(undefined, 5)).toEqual({ allowed: true });
    expect(evaluateResend(1000, 1000 + 59999)).toEqual({ allowed: false, remainingSeconds: 1 });
    expect(evaluateResend(1000, 1000 + 60000)).toEqual({ allowed: true });
    expect(evaluateResend(1000, 1000 + 60001)).toEqual({ allowed: true });
    expect(evaluateResend(1000, 1000)).toEqual({ allowed: false, remainingSeconds: 60 });
  });
});
