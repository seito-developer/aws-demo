import { openTicket } from "@app/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { handleSecondStepResend, handleSecondStepVerify, handleSignIn, handleSignUp, handleVerificationEmail } from "../../app/api/auth/_handlers";
import { handlePasswordChange, handleSignOut } from "../../app/api/auth/_protectedHandlers";
import { protectedRoute, type ProtectedDeps } from "../../lib/protectedRoute";
import { readTicket, sessionSetCookie, ticketClearCookie, ticketSetCookie } from "../../lib/authCookies";
import { KEY, fail, makeEnv, ok, post, setCookiesOf, ticketHeaderFrom } from "./helpers";

describe("sign-up and verification mail (8.2, 8.5, 8.18)", () => {
  it("calls signUp with a name from the local part and the /login?verified=1 callback", async () => {
    const env = makeEnv();
    const res = await handleSignUp(post("/api/auth/sign-up", { email: "taro@example.com", password: "password1" }), env.deps);
    expect(res.status).toBe(200);
    expect(env.client.calls[0]).toEqual({
      method: "signUp",
      input: { email: "taro@example.com", password: "password1", name: "taro", callbackURL: "https://app.example.com/login?verified=1" },
    });
  });

  it("registered and unregistered addresses get the same response; only 'mail sent' is said", async () => {
    const fresh = makeEnv({ signUp: ok({}) });
    const existing = makeEnv({ signUp: fail(422, "USER_ALREADY_EXISTS") });
    const a = await handleSignUp(post("/api/auth/sign-up", { email: "a@example.com", password: "password1" }), fresh.deps);
    const b = await handleSignUp(post("/api/auth/sign-up", { email: "a@example.com", password: "password1" }), existing.deps);
    expect(b.status).toBe(a.status);
    const body = await b.json();
    expect(body).toEqual(await a.json());
    expect(body.message).toContain("確認メールを送信しました");
    expect(JSON.stringify(body)).not.toMatch(/登録済み|使用できません|ALREADY/);
  });

  it("rejects a short password or a bad address without calling the backend", async () => {
    const env = makeEnv();
    const res = await handleSignUp(post("/api/auth/sign-up", { email: "bad", password: "short" }), env.deps);
    expect(res.status).toBe(400);
    expect((await res.json()).reasons).toEqual(["invalid_email", "password_too_short"]);
    expect(env.client.calls).toHaveLength(0);
  });

  it("verification-email and ticketless code resend give identical bodies for any address", async () => {
    const a = makeEnv({ resendVerificationEmail: ok({}) });
    const b = makeEnv({ resendVerificationEmail: fail(400, "USER_NOT_FOUND") });
    const ra = await handleVerificationEmail(post("/api/auth/verification-email", { email: "a@example.com" }), a.deps);
    const rb = await handleVerificationEmail(post("/api/auth/verification-email", { email: "zzz@example.com" }), b.deps);
    expect(ra.status).toBe(rb.status);
    expect(await ra.json()).toEqual(await rb.json());
    const c = await handleSecondStepResend(post("/api/auth/second-step/resend", {}), a.deps);
    const d = await handleSecondStepResend(post("/api/auth/second-step/resend", {}), b.deps);
    expect(await c.json()).toEqual(await d.json());
  });

  it("an unverified address gets no session and a resent confirmation mail", async () => {
    const env = makeEnv({ signInEmail: fail(403, "EMAIL_NOT_VERIFIED") });
    const res = await handleSignIn(post("/api/auth/sign-in", { email: "a@example.com", password: "password1" }), env.deps);
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(env.client.calls.some((c) => c.method === "resendVerificationEmail")).toBe(true);
  });
});

describe("enrollment success without a session cookie in the verify response", () => {
  it("uses the sealed session and marks the user enrolled", async () => {
    const env = makeEnv({
      signInEmail: ok({}, ["better-auth.session_token=pend.sess; Path=/; Max-Age=86400"]),
      verifyOtp: ok({ user: { id: "u9" } }),
    });
    const ticket = ticketHeaderFrom(await handleSignIn(post("/api/auth/sign-in", { email: "a@example.com", password: "password1" }), env.deps));
    const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "123456" }, ticket), env.deps);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().find((l) => l.startsWith("better-auth.session_token="))).toContain("pend.sess");
    expect(env.enrolled).toEqual(["u9"]);
  });
});

const signedIn = (cookie = "better-auth.session_token=s1.sig") => post("/api/auth/x", {}, cookie);

describe("sign-out (8.19, 10.2)", () => {
  it("calls signOut with the session cookie and clears it", async () => {
    const env = makeEnv();
    const res = await handleSignOut(signedIn(), env.deps);
    expect(res.status).toBe(200);
    expect(env.client.calls[0]).toEqual({ method: "signOut", input: { cookie: "better-auth.session_token=s1.sig" } });
    expect(res.headers.getSetCookie()[0]).toMatch(/^better-auth\.session_token=; Max-Age=0; Path=\//);
  });

  it("through protectedRoute: 401 without a session, signOut not called", async () => {
    const env = makeEnv();
    const deps: ProtectedDeps = {
      getSession: async () => null,
      isEnrolled: async () => true,
      now: () => new Date(),
      newRequestId: () => "r",
      log: () => {},
    };
    const h = protectedRoute(({ request }) => handleSignOut(request, env.deps), deps);
    expect((await h(signedIn())).status).toBe(401);
    expect(env.client.calls).toHaveLength(0);
  });
});

describe("password change (10.2-10.5)", () => {
  const change = (current: string, next: string) => post("/api/auth/password", { currentPassword: current, newPassword: next }, "better-auth.session_token=s1.sig");

  it("success: changePassword with the session cookie, no revokeOtherSessions", async () => {
    const env = makeEnv();
    const res = await runOk(env);
    expect(res.status).toBe(200);
    expect((await res.json()).message).toContain("変更しました");
    expect(JSON.stringify(env.client.calls)).not.toMatch(/revokeOtherSessions|code/);
    expect(env.client.calls[0]?.input).toEqual({ cookie: "better-auth.session_token=s1.sig", currentPassword: "old-pass-1", newPassword: "new-pass-123" });
  });
  async function runOk(env: ReturnType<typeof makeEnv>) {
    return handlePasswordChange(change("old-pass-1", "new-pass-123"), env.deps);
  }

  it("wrong current password: says so, no change; short new password: input error without a backend call", async () => {
    const env = makeEnv({ changePassword: fail(400, "INVALID_PASSWORD") });
    const wrong = await handlePasswordChange(change("bad", "new-pass-123"), env.deps);
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.code).toBe("current_password_incorrect");
    const before = env.client.calls.length;
    const short = await handlePasswordChange(change("old-pass-1", "short"), env.deps);
    expect(short.status).toBe(400);
    expect((await short.json()).reasons).toEqual(["password_too_short"]);
    expect(env.client.calls.length).toBe(before);
  });

  it("does not put passwords into logs on a backend failure", async () => {
    const env = makeEnv({ changePassword: fail(500, "BOOM") });
    await handlePasswordChange(change("old-pass-1", "new-pass-123"), env.deps);
    expect(env.logs.join("")).not.toMatch(/old-pass-1|new-pass-123|s1\.sig/);
  });
});

describe("cookie helpers (8.1)", () => {
  // Feature: ai-chatbot, Property 20: ticket の封入と開封 (cookie level)
  it("ticket cookie round-trips, hides values, and a changed cookie is invalid", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9]{8,40}$/), fc.stringMatching(/^[a-z]{3,10}$/), fc.integer({ min: 0, max: 2 ** 40 }), (value, name, now) => {
        const line = ticketSetCookie(
          { emailHash: "h", kind: "second_step", twoFactorCookies: [{ name, value }] },
          KEY,
          now,
          () => new Uint8Array(12).fill(3),
        );
        expect(line).toMatch(/HttpOnly; Secure; SameSite=Lax$/);
        expect(line).toContain("Path=/api/auth");
        expect(line).not.toContain(value);
        const token = line.split(";")[0]!.slice("ticket=".length);
        const req = post("/x", {}, `ticket=${token}`);
        const opened = readTicket(req, KEY, now + 599_000);
        expect(opened.ok && opened.payload.twoFactorCookies).toEqual([{ name, value }]);
        expect(readTicket(req, KEY, now + 600_001)).toEqual({ ok: false, reason: "expired" });
        const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
        expect(openTicket(flipped, KEY, now).ok).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("clear cookie and session cookie attributes", () => {
    expect(ticketClearCookie()).toBe("ticket=; Max-Age=0; Path=/api/auth; HttpOnly; Secure; SameSite=Lax");
    expect(sessionSetCookie({ name: "n", value: "a%3Db" }, false)).toBe("n=a%3Db; Path=/; HttpOnly; SameSite=Lax");
    expect(sessionSetCookie({ name: "__Secure-n", value: "v", maxAge: 5 }, false)).toContain("Secure");
    expect(setCookiesOf(new Response(null, { headers: { "set-cookie": sessionSetCookie({ name: "n", value: "v" }, true) } }))[0]?.name).toBe("n");
  });
});
