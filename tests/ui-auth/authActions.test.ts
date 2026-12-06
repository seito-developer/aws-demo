import { describe, expect, it } from "vitest";
import {
  CODE_TTL_NOTE, remainingSeconds, submitCode, submitResend, submitSignIn, submitSignUp, submitVerificationEmail,
} from "../../components/auth/authActions";
import { fakeApi, res } from "./helpers";

describe("sign-up (8.1, 8.5, 8.6)", () => {
  it("short password: shows the minimum, does not call the API", async () => {
    const api = fakeApi();
    const n = await submitSignUp(api, "a@example.com", "short");
    expect(n.kind).toBe("error");
    expect(n.text).toContain("8文字以上");
    expect(api.calls).toEqual([]);
  });
  it("success shows only the mail-sent notice, the same for any address", async () => {
    const a = await submitSignUp(fakeApi({ signUp: res(200, { message: "x" }) }), "a@example.com", "longenough1");
    const b = await submitSignUp(fakeApi({ signUp: res(200, { message: "y" }) }), "b@example.com", "longenough1");
    expect(a).toEqual(b);
    expect(a.text).toBe("確認メールを送信しました。メールを確認してください。");
  });
  it("unreachable server shows a network error", async () => {
    expect((await submitSignUp(fakeApi({ signUp: res(0) }), "a@example.com", "longenough1")).kind).toBe("error");
  });
});

describe("expired link resend (8.3)", () => {
  it("resends and shows the notice", async () => {
    const api = fakeApi({ verificationEmail: res(200) });
    const n = await submitVerificationEmail(api, "a@example.com");
    expect(n.kind).toBe("success");
    expect(api.calls[0]).toEqual({ method: "verificationEmail", args: ["a@example.com"] });
  });
});

describe("sign-in (8.4, 8.7, 8.8, 8.17, 8.23)", () => {
  it("code step with the resend time", async () => {
    const r = await submitSignIn(fakeApi({ signIn: res(200, { step: "code", resendAvailableAt: 1234 }) }), "a@example.com", "pw");
    expect(r).toEqual({ next: "code", resendAvailableAt: 1234 });
  });
  it("wrong credentials and locked show the server text; unverified shows the verification text", async () => {
    const bad = await submitSignIn(fakeApi({ signIn: res(401, { error: { code: "invalid_credentials", message: "メールアドレスまたはパスワードが正しくありません。" } }) }), "a@example.com", "pw");
    expect(bad).toMatchObject({ next: "stay", notice: { kind: "error", text: "メールアドレスまたはパスワードが正しくありません。" } });
    const locked = await submitSignIn(fakeApi({ signIn: res(429, { error: { code: "locked", message: "ロック中" } }) }), "a@example.com", "pw");
    expect(locked).toMatchObject({ next: "stay", notice: { text: "ロック中" } });
    const unv = await submitSignIn(fakeApi({ signIn: res(403, { error: { code: "EMAIL_NOT_VERIFIED", message: "確認が必要です" } }) }), "a@example.com", "pw");
    expect(unv).toMatchObject({ next: "stay", notice: { kind: "info", text: "確認が必要です" } });
  });
  it("rate limit shows the wait seconds", async () => {
    const r = await submitSignIn(fakeApi({ signIn: res(429, { error: { code: "rate_limited", message: "多すぎます" }, retryAfter: 30 }) }), "a@example.com", "pw");
    expect(r).toMatchObject({ next: "stay", notice: { text: expect.stringContaining("30秒") } });
  });
  it("empty fields do not call the API", async () => {
    const api = fakeApi();
    expect((await submitSignIn(api, "", "")).next).toBe("stay");
    expect(api.calls).toEqual([]);
  });
});

describe("code step (8.9, 8.11, 8.12, 8.14)", () => {
  it("success", async () => {
    expect(await submitCode(fakeApi({ verifyCode: res(200, { ok: true }) }), "123456")).toEqual({ next: "done" });
  });
  it("wrong code stays and can resend", async () => {
    const r = await submitCode(fakeApi({ verifyCode: res(400, { error: { code: "INVALID_CODE", message: "m" }, restartSignIn: false, canResend: true }) }), "000000");
    expect(r).toMatchObject({ next: "stay", canResend: true, notice: { text: "確認コードが正しくありません。" } });
  });
  it("expired code says 3 minutes and offers resend", async () => {
    const r = await submitCode(fakeApi({ verifyCode: res(400, { error: { code: "OTP_HAS_EXPIRED", message: "m" }, restartSignIn: false, canResend: true }) }), "000000");
    expect(r).toMatchObject({ next: "stay", canResend: true, notice: { text: expect.stringContaining("3分") } });
  });
  it("5 wrong codes, lost ticket (401) and unknown codes go back to the first step", async () => {
    for (const r of [
      res(400, { error: { code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", message: "m" }, restartSignIn: true, canResend: false }),
      res(401, { error: { code: "ticket_invalid", message: "途中状態が失効" }, restartSignIn: true }),
      res(400, { error: { code: "SOMETHING_NEW", message: "m" }, restartSignIn: true, canResend: false }),
    ]) {
      expect((await submitCode(fakeApi({ verifyCode: r }), "000000")).next).toBe("restart");
    }
  });
  it("locked (429) stays without resend and shows wait seconds", async () => {
    const r = await submitCode(fakeApi({ verifyCode: res(429, { error: { code: "ACCOUNT_TEMPORARILY_LOCKED", message: "待って" }, retryAfter: 90 }) }), "000000");
    expect(r).toMatchObject({ next: "stay", canResend: false, notice: { text: expect.stringContaining("90秒") } });
  });
  it("the 3-minute note comes from VERIFICATION_CODE_TTL_SECONDS", () => {
    expect(CODE_TTL_NOTE).toContain("3分");
  });
});

describe("resend (8.15, 8.16)", () => {
  it("under 60 s: no send, remaining seconds become a deadline", async () => {
    const r = await submitResend(fakeApi({ resendCode: res(429, { error: { code: "resend_too_soon", message: "m" }, remainingSeconds: 42 }) }), 1_000_000);
    expect(r).toMatchObject({ next: "wait", resendAvailableAt: 1_000_000 + 42_000 });
  });
  it("sent: success notice and next time", async () => {
    const r = await submitResend(fakeApi({ resendCode: res(200, { status: 200, message: "x", resendAvailableAt: 777 }) }), 0);
    expect(r).toMatchObject({ next: "sent", resendAvailableAt: 777 });
  });
  it("ticket gone restarts", async () => {
    expect((await submitResend(fakeApi({ resendCode: res(401, { error: { code: "ticket_invalid", message: "m" } }) }), 0)).next).toBe("restart");
  });
  it("remainingSeconds rounds up and never goes below 0", () => {
    expect(remainingSeconds(10_500, 10_000)).toBe(1);
    expect(remainingSeconds(10_000, 20_000)).toBe(0);
    expect(remainingSeconds(undefined, 0)).toBe(0);
  });
});
