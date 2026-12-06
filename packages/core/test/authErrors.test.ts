import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { mapAuthError, mapSecondStepError, CREDENTIAL_FAILURE_CODES } from "../src/authErrors";

describe("mapAuthError", () => {
  // Feature: ai-chatbot, Property 16: 認証エラーの文言
  it("Property 16", () => {
    const first = mapAuthError(CREDENTIAL_FAILURE_CODES[0]).message;
    fc.assert(
      fc.property(fc.constantFrom(...CREDENTIAL_FAILURE_CODES), (code) => {
        const m = mapAuthError(code).message;
        return m === first && !/メールアドレスが(誤|間違)|パスワードが(誤|間違)|登録されていません|存在しません/.test(m);
      }),
      { numRuns: 100 },
    );
  });
  it("LOCKED differs", () => {
    expect(mapAuthError("LOCKED").message).not.toBe(mapAuthError("USER_NOT_FOUND").message);
  });
});

describe("mapSecondStepError", () => {
  it.each([
    ["INVALID_CODE", false, true],
    ["OTP_HAS_EXPIRED", false, true],
    ["TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", true, false],
    ["ACCOUNT_TEMPORARILY_LOCKED", false, false],
    ["INVALID_TWO_FACTOR_COOKIE", true, false],
  ])("%s", (code, restartSignIn, canResend) => {
    const r = mapSecondStepError(code);
    expect(r.restartSignIn).toBe(restartSignIn);
    expect(r.canResend).toBe(canResend);
    expect(r.message.length).toBeGreaterThan(0);
  });
  it("expired mentions 3 minutes", () => {
    expect(mapSecondStepError("OTP_HAS_EXPIRED").message).toContain("3分");
  });
});
