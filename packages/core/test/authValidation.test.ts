import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { validateSignUp, validatePasswordChange } from "../src/authValidation";

const validEmail = fc
  .tuple(fc.stringMatching(/^[a-z0-9]{1,10}$/), fc.stringMatching(/^[a-z]{1,8}$/), fc.stringMatching(/^[a-z]{2,4}$/))
  .map(([l, d, t]) => `${l}@${d}.${t}`);
const anyPassword = fc.oneof(fc.string({ maxLength: 20 }), fc.string({ unit: "grapheme", maxLength: 20 }));
const len = (s: string): number => Array.from(s).length;

describe("validateSignUp", () => {
  // Feature: ai-chatbot, Property 15: サインアップ入力の検証
  it("Property 15", () => {
    fc.assert(
      fc.property(fc.oneof(validEmail, fc.string()), anyPassword, (email, pw) => {
        const r = validateSignUp(email, pw);
        const emailOk = validateSignUp(email, "x".repeat(8));
        const emailValid = emailOk.ok;
        const pwOk = len(pw) >= 8;
        if (emailValid && pwOk) return r.ok === true;
        if (r.ok) return false;
        return (
          r.reasons.includes("invalid_email") === !emailValid &&
          r.reasons.includes("password_too_short") === !pwOk
        );
      }),
      { numRuns: 200 },
    );
  });
  it("examples", () => {
    expect(validateSignUp("a@b.co", "12345678")).toEqual({ ok: true });
    expect(validateSignUp("a@b", "1234567")).toEqual({
      ok: false,
      reasons: ["invalid_email", "password_too_short"],
    });
    expect(validateSignUp("a b@c.jp", "12345678").ok).toBe(false);
  });
});

describe("validatePasswordChange", () => {
  // Feature: ai-chatbot, Property 21: パスワード変更の入力検証
  it("Property 21", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }), anyPassword, (current, next) => {
        const r = validatePasswordChange({ current, next });
        const curOk = current.length > 0;
        const nextOk = len(next) >= 8;
        if (curOk && nextOk) return r.ok === true;
        if (r.ok) return false;
        return (
          r.reasons.includes("current_required") === !curOk &&
          r.reasons.includes("password_too_short") === !nextOk
        );
      }),
      { numRuns: 200 },
    );
  });
});
