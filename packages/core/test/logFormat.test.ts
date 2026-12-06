import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { formatErrorLog } from "../src/logFormat";

const secret = fc.stringMatching(/^[A-Za-z0-9]{12,24}$/).map((s) => `SECRET_${s}`);
const KEYS = ["content", "password", "token", "authorization", "cookie", "apiKey", "code", "otp", "verificationCode", "verificationLink", "twoFactor", "ticket", "session"];
const caseVariant = (k: string): fc.Arbitrary<string> =>
  fc.boolean().map((up) => (up ? k.toUpperCase() : k.toLowerCase()));

describe("formatErrorLog", () => {
  // Feature: ai-chatbot, Property 11: ログに機微情報を含めない
  it("Property 11", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.constantFrom(...KEYS).chain(caseVariant), secret), { minLength: 1, maxLength: 8 }),
        fc.stringMatching(/^req-[0-9a-f]{8}$/),
        (pairs, requestId) => {
          const context: Record<string, unknown> = { nested: { inner: pairs[0][1] } };
          // nested は機微キーではないが、その中の機微キーも除去されることを確認する
          context.nested = Object.fromEntries(pairs.slice(0, 1).map(([k, v]) => [k, v]));
          for (const [k, v] of pairs) context[k] = v;
          const out = formatErrorLog({ occurredAt: "2026-01-01T00:00:00.000Z", errorType: "TypeError", requestId, context });
          return (
            pairs.every(([, v]) => !out.includes(v)) &&
            out.includes("2026-01-01T00:00:00.000Z") &&
            out.includes("TypeError") &&
            out.includes(requestId)
          );
        },
      ),
      { numRuns: 200 },
    );
  });
  it("keeps non-sensitive context", () => {
    const out = formatErrorLog({ occurredAt: "t", errorType: "e", requestId: "r", context: { status: 500 } });
    expect(JSON.parse(out).context).toEqual({ status: 500 });
  });
});
