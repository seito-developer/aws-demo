// Task 12.2: a session ends `expiresIn` after it was issued, even while in use, and sign-out ends it at once.
// Needs a local stack started from a LOCAL-ONLY copy of amplify.jsonc with a short session, e.g.
//   "session": { "expiresIn": 300, "updateAge": 3600 }  (300 is the platform minimum)
// (the production amplify.jsonc keeps 86400). Then:
//   LOCAL_STACK_URL=... LOCAL_MAIL_URL=... LOCAL_APP_URL=... LOCAL_SESSION_SECONDS=300 pnpm vitest run tests/integration/session.local.test.ts
import { describe, expect, it } from "vitest";
import { APP_URL, BACKEND_URL, mailsTo, sleep, uniqueEmail, waitForMail } from "./localStack";

const SESSION_SECONDS = Number(process.env.LOCAL_SESSION_SECONDS ?? 0);

async function signedInCookie(): Promise<string> {
  const email = uniqueEmail("sess");
  const password = "Passw0rd!sess";
  const jar = new Map<string, string>();
  const call = async (path: string, body: unknown): Promise<number> => {
    const res = await fetch(`${APP_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP_URL, cookie: [...jar].map(([n, v]) => `${n}=${v}`).join("; ") },
      body: JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const i = pair.indexOf("=");
      if (pair.slice(i + 1) === "" || /max-age=0/i.test(line)) jar.delete(pair.slice(0, i));
      else jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return res.status;
  };
  await call("/api/auth/sign-up", { email, password });
  const [text] = await waitForMail(email, /verify-email/);
  await fetch(text?.match(/https?:\/\/\S+/)?.[0] ?? "", { redirect: "manual" });
  const before = (await mailsTo(email)).length;
  expect(await call("/api/auth/sign-in", { email, password })).toBe(200);
  let code = "";
  for (let i = 0; i < 30 && !code; i++) {
    const mails = await mailsTo(email);
    if (mails.length > before) code = mails[0]?.text.match(/\b(\d{6})\b/)?.[1] ?? "";
    else await sleep(300);
  }
  expect(await call("/api/auth/second-step/verify", { code })).toBe(200);
  jar.delete("ticket");
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

const conversations = async (cookie: string): Promise<{ status: number; body: unknown }> => {
  const res = await fetch(`${APP_URL}/api/conversations`, { headers: { cookie } });
  return { status: res.status, body: await res.json().catch(() => null) };
};

describe.skipIf(!BACKEND_URL || !APP_URL || !SESSION_SECONDS)("session lifetime on the local stack (12.2)", () => {
  it("is not extended by use and ends expiresIn after issue; then Chat_API is 401 and /chat goes to the login page", async () => {
    const cookie = await signedInCookie();
    const issued = Date.now();
    const timeline: [number, number][] = [];
    // Use the session every 20 s until past expiresIn.
    while (Date.now() - issued < (SESSION_SECONDS + 15) * 1000) {
      timeline.push([Math.round((Date.now() - issued) / 1000), (await conversations(cookie)).status]);
      await sleep(20_000);
    }
    const final = await conversations(cookie);
    timeline.push([Math.round((Date.now() - issued) / 1000), final.status]);
    console.log("[12.2] seconds since issue -> /api/conversations status", JSON.stringify(timeline));
    expect(timeline[0]?.[1]).toBe(200);
    expect(final.status).toBe(401);
    // Every call inside the lifetime worked, every call after it failed.
    for (const [s, status] of timeline) {
      if (s < SESSION_SECONDS - 2) expect(status).toBe(200);
      if (s > SESSION_SECONDS + 2) expect(status).toBe(401);
    }
    const page = await fetch(`${APP_URL}/chat`, { headers: { cookie }, redirect: "manual" });
    console.log("[12.2] /chat after expiry ->", page.status, page.headers.get("location"));
    expect([302, 303, 307, 308]).toContain(page.status);
    expect(page.headers.get("location") ?? "").toMatch(/\/login/);
  }, (SESSION_SECONDS + 90) * 1000);

  it("rejects the same session after sign-out", async () => {
    const cookie = await signedInCookie();
    expect((await conversations(cookie)).status).toBe(200);
    const out = await fetch(`${APP_URL}/api/auth/sign-out`, { method: "POST", headers: { origin: APP_URL, cookie } });
    expect(out.status).toBe(200);
    expect((await conversations(cookie)).status).toBe(401);
  }, 60_000);
});
