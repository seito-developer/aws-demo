// Task 12.1: email two-step verification on the local stack, through the app's own /api/auth routes.
// Needs `aws amplifygen3 local run` (backend + Mailpit) and `next dev` pointed at it.
// Run: LOCAL_STACK_URL=http://localhost:3001 LOCAL_MAIL_URL=http://localhost:8026 LOCAL_APP_URL=http://localhost:3000 \
//        pnpm vitest run tests/integration
// LOCAL_SLOW=1 also measures the 3-minute code expiry (waits about 3 minutes).
import { describe, expect, it } from "vitest";
import {
  APP_URL,
  BACKEND_URL,
  PUBLISHABLE_KEY,
  backendPost,
  cookieHeader,
  directSignIn,
  jwtFor,
  mailsTo,
  signUpVerified,
  sleep,
  uniqueEmail,
  waitForMail,
} from "./localStack";

const CODE = /\b(\d{6})\b/;

/** Minimal cookie jar for the app's cookies (ticket, session). */
class Browser {
  private jar = new Map<string, string>();
  cookie(): string {
    return [...this.jar].map(([n, v]) => `${n}=${v}`).join("; ");
  }
  async call(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await fetch(`${APP_URL}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: APP_URL, cookie: this.cookie() },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (value === "" || /max-age=0/i.test(line)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw: text.slice(0, 80) };
    }
    return { status: res.status, body: parsed };
  }
}

/** Codes mailed to `email`, newest first. */
async function codes(email: string): Promise<string[]> {
  return (await mailsTo(email)).filter((m) => !/verify-email/.test(m.text)).map((m) => m.text.match(CODE)?.[1] ?? "");
}

async function newCode(email: string, before: number): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const list = await codes(email);
    if (list.length > before && list[0]) return list[0];
    await sleep(300);
  }
  throw new Error("no new code");
}

/** Signs up and verifies the address through the app, then signs in and enters the code. */
async function enrolledViaApp(): Promise<{ email: string; password: string; browser: Browser }> {
  const email = uniqueEmail("tfa");
  const password = "Passw0rd!tfa";
  const browser = new Browser();
  expect((await browser.call("/api/auth/sign-up", { email, password })).status).toBe(200);
  const [text] = await waitForMail(email, /verify-email/);
  const link = text?.match(/https?:\/\/\S+/)?.[0] ?? "";
  const opened = await fetch(link, { redirect: "manual" });
  console.log("[12.1] verification link ->", opened.status, opened.headers.get("location"));
  expect(opened.headers.get("location")).toBe(`${APP_URL}/login?verified=1`);
  const before = (await codes(email)).length;
  const signIn = await browser.call("/api/auth/sign-in", { email, password });
  expect(signIn).toMatchObject({ status: 200, body: { step: "code" } });
  const code = await newCode(email, before);
  expect((await browser.call("/api/auth/second-step/verify", { code })).status).toBe(200);
  return { email, password, browser };
}

describe.skipIf(!BACKEND_URL || !APP_URL)("two-step verification on the local stack (12.1)", () => {
  it("sign-up -> verification link -> sign-in -> Mailpit code -> conversations", async () => {
    const { browser } = await enrolledViaApp();
    expect(await browser.call("/api/conversations")).toEqual({ status: 200, body: { conversations: [] } });
    const page = await fetch(`${APP_URL}/chat`, { headers: { cookie: browser.cookie() }, redirect: "manual" });
    expect(page.status).toBe(200);
  }, 60_000);

  it("sign-in before the address is verified gives EMAIL_NOT_VERIFIED and no session", async () => {
    const email = uniqueEmail("unverified");
    const b = new Browser();
    await b.call("/api/auth/sign-up", { email, password: "Passw0rd!unv" });
    const res = await b.call("/api/auth/sign-in", { email, password: "Passw0rd!unv" });
    console.log("[12.1] unverified sign-in ->", res.status, JSON.stringify(res.body));
    expect(res.status).toBe(403);
    expect(b.cookie()).toBe("");
  }, 30_000);

  it("password only, registered user: direct /auth/sign-in/email gives twoFactorRedirect and no usable session", async () => {
    const { email, password } = await enrolledViaApp();
    const res = await backendPost("/sign-in/email", { email, password });
    const body = (await res.json()) as Record<string, unknown>;
    console.log("[12.1] direct sign-in (enrolled) ->", res.status, JSON.stringify(body));
    expect(body.twoFactorRedirect).toBe(true);
    const cookie = cookieHeader(res);
    expect((await jwtFor(cookie)).status).toBe(401);
    const app = await fetch(`${APP_URL}/api/conversations`, { headers: { cookie } });
    expect(app.status).toBe(401);
  }, 60_000);

  it("password only, not-yet-enrolled user: the session's JWT reads no rows and Chat_API says second_step_required", async () => {
    const email = uniqueEmail("bypass");
    await signUpVerified(email, "Passw0rd!byp");
    const cookie = await directSignIn(email, "Passw0rd!byp");
    const { token } = await jwtFor(cookie);
    expect(token).toBeTruthy();
    const auth = { apikey: PUBLISHABLE_KEY, authorization: `Bearer ${token}` };
    const read = await fetch(`${BACKEND_URL}/rest/conversations?select=id`, { headers: auth });
    expect(await read.json()).toEqual([]);
    const write = await fetch(`${BACKEND_URL}/rest/conversations`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ title: "bypass" }),
    });
    console.log("[12.1] unenrolled insert ->", write.status);
    expect(write.ok).toBe(false);
    const app = await fetch(`${APP_URL}/api/conversations`, { headers: { cookie } });
    expect(app.status).toBe(401);
    expect(await app.json()).toEqual({ error: "second_step_required" });
  }, 60_000);

  it("records code rules: resend invalidates the old code, used code is refused, 6th input refused, lock after 10 failures", async () => {
    const { email, password } = await enrolledViaApp();
    const results: Record<string, unknown> = {};

    // Used code: sign in again and try the code that already worked.
    const b = new Browser();
    const usedCode = (await codes(email))[0];
    let before = (await codes(email)).length;
    await b.call("/api/auth/sign-in", { email, password });
    const fresh = await newCode(email, before);
    const reuse = await b.call("/api/auth/second-step/verify", { code: usedCode });
    results.reuseUsedCode = [reuse.status, (reuse.body.error as { code?: string } | undefined)?.code];
    expect(reuse.status).toBe(400);

    // Unknown 2: a new send-otp makes the previous code invalid (backend call, the app's resend has a 60 s gap).
    const tf = await backendPost("/sign-in/email", { email, password });
    const tfCookie = cookieHeader(tf);
    before = (await codes(email)).length;
    await backendPost("/two-factor/send-otp", {}, tfCookie);
    const c1 = await newCode(email, before);
    before = (await codes(email)).length;
    await backendPost("/two-factor/send-otp", {}, tfCookie);
    await newCode(email, before);
    const old = await backendPost("/two-factor/verify-otp", { code: c1 }, tfCookie);
    results.oldCodeAfterResend = [old.status, ((await old.json()) as { code?: string }).code];
    expect(old.ok).toBe(false);

    // 6th input: 5 wrong codes on the app's ticket, then the right one.
    const wrong: unknown[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await b.call("/api/auth/second-step/verify", { code: "000000" });
      wrong.push([r.status, (r.body.error as { code?: string } | undefined)?.code]);
    }
    results.fiveWrong = wrong;
    const sixth = await b.call("/api/auth/second-step/verify", { code: fresh });
    results.sixthWithRightCode = [sixth.status, (sixth.body.error as { code?: string } | undefined)?.code, sixth.body.restartSignIn];
    expect(sixth.status).not.toBe(200);

    // Lock: keep failing with new challenges until the platform locks the account.
    let lockedAt = 0;
    // Sent to the platform so far: reuse + old code + five wrong. The sixth never left the app (ticket already cleared).
    let failures = 1 + 1 + 5;
    for (let round = 0; round < 4 && !lockedAt; round++) {
      const c = new Browser();
      before = (await codes(email)).length;
      const s = await c.call("/api/auth/sign-in", { email, password });
      if (s.status !== 200) {
        results.signInWhileLocked = [s.status, s.body];
        break;
      }
      await newCode(email, before);
      for (let i = 0; i < 4 && !lockedAt; i++) {
        const r = await c.call("/api/auth/second-step/verify", { code: "000000" });
        failures++;
        if ((r.body.error as { code?: string } | undefined)?.code === "ACCOUNT_TEMPORARILY_LOCKED") {
          lockedAt = failures;
          results.lockResponse = [r.status, r.body.retryAfter ?? null];
        }
      }
    }
    results.lockedAtFailure = lockedAt;
    console.log("[12.1] code rules", JSON.stringify(results));
    expect(lockedAt).toBeGreaterThan(0);
  }, 120_000);

  it("wrong current password on /api/auth/password gives current_password_incorrect", async () => {
    const { browser } = await enrolledViaApp();
    const res = await browser.call("/api/auth/password", { currentPassword: "Wrong0000!x", newPassword: "Passw0rd!new1" });
    console.log("[12.1] password change, wrong current ->", res.status, JSON.stringify(res.body));
    expect(res.status).toBe(400);
    expect((res.body.error as { code?: string } | undefined)?.code ?? res.body.error).toBe("current_password_incorrect");
  }, 60_000);

  it.skipIf(!process.env.LOCAL_SLOW)("a code expires after 3 minutes", async () => {
    const email = uniqueEmail("expiry");
    const password = "Passw0rd!exp";
    const b = new Browser();
    await b.call("/api/auth/sign-up", { email, password });
    const [text] = await waitForMail(email, /verify-email/);
    await fetch(text?.match(/https?:\/\/\S+/)?.[0] ?? "", { redirect: "manual" });
    const before = (await codes(email)).length;
    await b.call("/api/auth/sign-in", { email, password });
    const code = await newCode(email, before);
    await sleep(185_000);
    const res = await b.call("/api/auth/second-step/verify", { code });
    console.log("[12.1] code after 185 s ->", res.status, JSON.stringify(res.body));
    expect(res.status).not.toBe(200);
  }, 240_000);
});
