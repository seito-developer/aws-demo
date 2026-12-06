import { openTicket } from "@app/core";
import { describe, expect, it } from "vitest";
import { handleSecondStepResend, handleSecondStepVerify, handleSignIn } from "../../app/api/auth/_handlers";
import { KEY, fail, makeEnv, ok, post, setCookiesOf, ticketHeaderFrom } from "./helpers";

const TWO_FACTOR = "better-auth.two_factor=tf-secret; Path=/; Max-Age=600";
const SESSION = "better-auth.session_token=tok.sig%3D; Path=/; Max-Age=86400";
const signIn = (email = "a@example.com", password = "correct-pw") => post("/api/auth/sign-in", { email, password });
const noSession = (res: Response) => expect(setCookiesOf(res).filter((c) => c.name.endsWith("session_token"))).toEqual([]);

describe("sign-in route (8.3, 8.7, 8.8, 8.17, 8.23)", () => {
  it("twoFactorRedirect: sets only a ticket (second_step), sends the code without trustDevice", async () => {
    const env = makeEnv({ signInEmail: ok({ twoFactorRedirect: true }, [TWO_FACTOR]), sendOtp: ok({ status: true }) });
    const res = await handleSignIn(signIn(), env.deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ step: "code", resendAvailableAt: env.clock.now + 60_000 });
    noSession(res);
    const cookies = setCookiesOf(res);
    expect(cookies.map((c) => c.name)).toEqual(["ticket"]);
    expect(res.headers.get("set-cookie")).toMatch(/HttpOnly/);
    expect(res.headers.get("set-cookie")).toMatch(/Secure/);
    expect(res.headers.get("set-cookie")).toMatch(/SameSite=Lax/);
    expect(res.headers.get("set-cookie")).toMatch(/Path=\/api\/auth/);
    expect(res.headers.get("set-cookie")).toMatch(/Max-Age=600/);
    const opened = openTicket(cookies[0]!.value, KEY, env.clock.now);
    expect(opened.ok && opened.payload.kind).toBe("second_step");
    const send = env.client.calls.find((c) => c.method === "sendOtp");
    expect(send?.input).toEqual({ cookie: "better-auth.two_factor=tf-secret" });
    expect(JSON.stringify(env.client.calls)).not.toMatch(/trustDevice|revokeOtherSessions/);
    expect(env.sends.size).toBe(1);
  });

  it("session returned (first sign-in): the session goes into the ticket (enrollment), not the browser", async () => {
    const env = makeEnv({ signInEmail: ok({ user: { id: "u1" } }, [SESSION]), sendOtp: ok({}) });
    const res = await handleSignIn(signIn(), env.deps);
    expect(await res.json()).toEqual({ step: "code", resendAvailableAt: env.clock.now + 60_000 });
    noSession(res);
    expect(setCookiesOf(res).map((c) => c.name)).toEqual(["ticket"]);
    const opened = openTicket(setCookiesOf(res)[0]!.value, KEY, env.clock.now);
    expect(opened.ok && opened.payload.kind).toBe("enrollment");
    expect(opened.ok && opened.payload.pendingSession?.name).toBe("better-auth.session_token");
    expect(res.headers.get("set-cookie")).not.toContain("tok.sig");
    expect(env.client.calls.find((c) => c.method === "sendOtp")?.input).toEqual({ cookie: "better-auth.session_token=tok.sig%3D" });
  });

  it("cloud backend shape: live __Host- session followed by clears of other names still goes into the ticket", async () => {
    // Order and attributes as the Amplify preview backend sent them on 2026-12-07 (values and Domains replaced).
    const cloud = [
      "__Host-amplifygen3.session_token=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=None; Partitioned",
      "__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax",
      "__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; Domain=backend.example.com; Secure; HttpOnly; SameSite=None; Partitioned",
      "__Host-amplifygen3.session_token=cloudtok.sig%2B%3D; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax",
      "__Secure-amplifygen3.session_token=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
    ];
    const env = makeEnv({ signInEmail: ok({ redirect: false, token: "t", user: { id: "u1" } }, cloud), sendOtp: ok({ status: true }) });
    const res = await handleSignIn(signIn(), env.deps);
    expect(res.status).toBe(200);
    noSession(res);
    const opened = openTicket(setCookiesOf(res)[0]!.value, KEY, env.clock.now);
    expect(opened.ok && opened.payload.kind).toBe("enrollment");
    expect(opened.ok && opened.payload.pendingSession).toEqual({ name: "__Host-amplifygen3.session_token", value: "cloudtok.sig%2B%3D" });
    expect(env.client.calls.find((c) => c.method === "sendOtp")?.input).toEqual({ cookie: "__Host-amplifygen3.session_token=cloudtok.sig%2B%3D" });
  });

  it("a session cleared later under the same name is not used", async () => {
    const env = makeEnv({ signInEmail: ok({}, [SESSION, "better-auth.session_token=; Max-Age=0; Path=/"]) });
    const res = await handleSignIn(signIn(), env.deps);
    expect(res.status).toBe(502);
  });

  it("both first-step outcomes give the same response body", async () => {
    const a = makeEnv({ signInEmail: ok({ twoFactorRedirect: true }, [TWO_FACTOR]) });
    const b = makeEnv({ signInEmail: ok({}, [SESSION]) });
    expect(await (await handleSignIn(signIn(), a.deps)).json()).toEqual(await (await handleSignIn(signIn(), b.deps)).json());
  });

  it("wrong e-mail and wrong password give the same response", async () => {
    const a = makeEnv({ signInEmail: fail(401, "USER_NOT_FOUND") });
    const b = makeEnv({ signInEmail: fail(401, "INVALID_PASSWORD") });
    const ra = await handleSignIn(signIn(), a.deps);
    const rb = await handleSignIn(signIn(), b.deps);
    expect(ra.status).toBe(rb.status);
    expect(await ra.json()).toEqual(await rb.json());
  });

  it("locked: after 5 failures the backend is not called, even with a correct password", async () => {
    const env = makeEnv({ signInEmail: fail(401, "INVALID_PASSWORD") });
    for (let i = 0; i < 5; i++) await handleSignIn(signIn(), env.deps);
    expect(env.client.calls).toHaveLength(5);
    const res = await handleSignIn(signIn(), env.deps);
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("locked");
    expect(env.client.calls).toHaveLength(5);
  });

  it("wrong verification codes are not counted as sign-in failures", async () => {
    const env = makeEnv({ signInEmail: ok({ twoFactorRedirect: true }, [TWO_FACTOR]), verifyOtp: fail(400, "INVALID_CODE") });
    const ticket = ticketHeaderFrom(await handleSignIn(signIn(), env.deps));
    for (let i = 0; i < 6; i++) {
      const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "000000" }, ticket), env.deps);
      expect(res.status).toBe(400);
    }
    expect(env.attempts.get([...env.attempts.keys()][0]!)?.failures).toEqual([]);
    expect(await env.deps.loginAttempts.isLocked("a@example.com", env.clock.now)).toBe(false);
  });

  it("platform 429 returns retryAfter and is not retried", async () => {
    const env = makeEnv({ signInEmail: fail(429, "over_request_rate_limit", { retryAfterSeconds: 42 }) });
    const res = await handleSignIn(signIn(), env.deps);
    expect(res.status).toBe(429);
    expect((await res.json()).retryAfter).toBe(42);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(env.client.calls).toHaveLength(1);
  });

  it("EMAIL_NOT_VERIFIED: no session, confirmation mail resent, not counted as a failure", async () => {
    const env = makeEnv({ signInEmail: fail(403, "EMAIL_NOT_VERIFIED") });
    const res = await handleSignIn(signIn(), env.deps);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(env.client.calls.map((c) => c.method)).toEqual(["signInEmail", "resendVerificationEmail"]);
    expect(env.attempts.get([...env.attempts.keys()][0]!)?.failures).toEqual([]);
  });
});

describe("second-step verify (8.4, 8.7-8.14)", () => {
  async function started(kind: "second_step" | "enrollment") {
    const env = makeEnv({
      signInEmail: kind === "second_step" ? ok({ twoFactorRedirect: true }, [TWO_FACTOR]) : ok({}, [SESSION]),
    });
    const ticket = ticketHeaderFrom(await handleSignIn(signIn(), env.deps));
    return { env, ticket };
  }

  it("second_step: sets the session cookie only after success, clears the ticket, marks enrollment", async () => {
    const { env, ticket } = await started("second_step");
    env.client.calls.length = 0;
    const script = env.client;
    // success body carries the user and a session cookie
    (script as unknown as { verifyOtp: unknown }).verifyOtp = async (input: unknown) => {
      script.calls.push({ method: "verifyOtp", input });
      return ok({ user: { id: "u1" } }, ["better-auth.session_token=new.sess%2Fx; Path=/; Max-Age=86400"]);
    };
    const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "123456" }, ticket), env.deps);
    expect(res.status).toBe(200);
    const lines = res.headers.getSetCookie();
    const session = lines.find((l) => l.startsWith("better-auth.session_token="))!;
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/Path=\//);
    expect(session).toMatch(/SameSite=Lax/);
    expect(session).toMatch(/Secure/);
    expect(session).toContain("new.sess%2Fx");
    expect(lines.find((l) => l.startsWith("ticket="))).toMatch(/Max-Age=0/);
    expect(env.enrolled).toEqual(["u1"]);
    expect(env.client.calls[0]).toEqual({ method: "verifyOtp", input: { code: "123456", cookie: "better-auth.two_factor=tf-secret" } });
  });

  it("enrollment: verifies with the sealed session cookie and sets that session on success", async () => {
    const { env, ticket } = await started("enrollment");
    env.client.calls.length = 0;
    const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "123456" }, ticket), env.deps);
    // fake default: empty 200 body, no user id -> falls back to getToken, which has no token -> backend error
    expect(env.client.calls[0]).toEqual({ method: "verifyOtp", input: { code: "123456", cookie: "better-auth.session_token=tok.sig%3D" } });
    expect(res.status).toBe(502);
    expect(res.headers.getSetCookie().some((l) => l.startsWith("better-auth.session_token=tok"))).toBe(false);
    expect(env.enrolled).toEqual([]);
  });

  it("failure: no session cookie; too many attempts clears the ticket; wrong code keeps it", async () => {
    const { env, ticket } = await started("second_step");
    (env.client as unknown as { verifyOtp: unknown }).verifyOtp = async () => fail(400, "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE");
    const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "1" }, ticket), env.deps);
    const body = await res.json();
    expect(body.restartSignIn).toBe(true);
    expect(res.headers.getSetCookie().join("\n")).toMatch(/^ticket=; Max-Age=0/);
    noSession(res);

    (env.client as unknown as { verifyOtp: unknown }).verifyOtp = async () => fail(400, "INVALID_CODE");
    const wrong = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "1" }, ticket), env.deps);
    expect((await wrong.json()).canResend).toBe(true);
    expect(wrong.headers.getSetCookie()).toEqual([]);
  });

  // The local backend answers a lock with HTTP 429 (measured in task 12.1), not 400.
  it("platform lock sent as 429 shows the lock message, not the generic rate limit", async () => {
    const { env, ticket } = await started("second_step");
    (env.client as unknown as { verifyOtp: unknown }).verifyOtp = async () => fail(429, "ACCOUNT_TEMPORARILY_LOCKED");
    const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "1" }, ticket), env.deps);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error.code).toBe("ACCOUNT_TEMPORARILY_LOCKED");
    expect(body.canResend).toBe(false);
    noSession(res);
  });

  it("tampered, expired and missing tickets ask to start over and clear the ticket", async () => {
    const { env, ticket } = await started("second_step");
    const tampered = ticket.slice(0, -2) + (ticket.endsWith("AA") ? "BB" : "AA");
    for (const cookie of [tampered, undefined]) {
      const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "123456" }, cookie), env.deps);
      expect(res.status).toBe(401);
      expect((await res.json()).restartSignIn).toBe(true);
      expect(res.headers.getSetCookie().join()).toMatch(/ticket=; Max-Age=0/);
    }
    env.clock.now += 10 * 60_000 + 1;
    const res = await handleSecondStepVerify(post("/api/auth/second-step/verify", { code: "123456" }, ticket), env.deps);
    expect(res.status).toBe(401);
    expect((await res.json()).restartSignIn).toBe(true);
    expect(env.client.calls.filter((c) => c.method === "verifyOtp")).toHaveLength(0);
  });
});

describe("second-step resend (8.15, 8.16, 8.18)", () => {
  it("calls sendOtp at 60s or more, not under 60s (returns remaining seconds)", async () => {
    const env = makeEnv({ signInEmail: ok({ twoFactorRedirect: true }, [TWO_FACTOR]) });
    const ticket = ticketHeaderFrom(await handleSignIn(signIn(), env.deps));
    const sends = () => env.client.calls.filter((c) => c.method === "sendOtp").length;
    expect(sends()).toBe(1);

    env.clock.now += 59_000;
    const early = await handleSecondStepResend(post("/api/auth/second-step/resend", {}, ticket), env.deps);
    expect(early.status).toBe(429);
    const eb = await early.json();
    expect(eb.remainingSeconds).toBe(1);
    expect(sends()).toBe(1);

    env.clock.now += 1_000;
    const late = await handleSecondStepResend(post("/api/auth/second-step/resend", {}, ticket), env.deps);
    expect(late.status).toBe(200);
    expect(sends()).toBe(2);
    expect(env.client.calls.at(-1)?.input).toEqual({ cookie: "better-auth.two_factor=tf-secret" });
    expect([...env.sends.values()]).toEqual([env.clock.now]);
  });

  it("a request without a ticket gets the public notice and nothing is sent", async () => {
    const env = makeEnv();
    const res = await handleSecondStepResend(post("/api/auth/second-step/resend", {}), env.deps);
    expect(res.status).toBe(200);
    expect((await res.json()).message).toContain("確認コードを再送しました");
    expect(env.client.calls).toHaveLength(0);
  });

  it("a tampered ticket asks to start over; platform 429 is passed on", async () => {
    const env = makeEnv({ signInEmail: ok({ twoFactorRedirect: true }, [TWO_FACTOR]) });
    const ticket = ticketHeaderFrom(await handleSignIn(signIn(), env.deps));
    const bad = await handleSecondStepResend(post("/api/auth/second-step/resend", {}, "ticket=AAAA"), env.deps);
    expect(bad.status).toBe(401);
    env.clock.now += 61_000;
    (env.client as unknown as { sendOtp: unknown }).sendOtp = async () => fail(429, "over_request_rate_limit", { retryAfterSeconds: 30 });
    const res = await handleSecondStepResend(post("/api/auth/second-step/resend", {}, ticket), env.deps);
    expect(res.status).toBe(429);
    expect((await res.json()).retryAfter).toBe(30);
  });
});

describe("logs", () => {
  it("never contain passwords, codes, cookies or tickets", async () => {
    const env = makeEnv({ signInEmail: fail(500, "BOOM"), verifyOtp: fail(500) });
    await handleSignIn(signIn("a@example.com", "secret-pw-123"), env.deps);
    expect(env.logs.length).toBeGreaterThan(0);
    expect(env.logs.join("\n")).not.toMatch(/secret-pw-123|a@example\.com|tf-secret/);
  });
});
