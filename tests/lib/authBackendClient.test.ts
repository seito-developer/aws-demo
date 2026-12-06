import { describe, expect, it } from "vitest";
import { createAuthBackendClient, parseSetCookie, toCookieHeader } from "../../lib/authBackendClient";
import { createFakeAuthBackendClient } from "../../lib/fakeAuthBackendClient";

type Seen = { url: string; init: RequestInit };

function setup(respond: () => Response) {
  const seen: Seen[] = [];
  const client = createAuthBackendClient({
    backendUrl: "https://abc.backend.example.com/",
    publishableKey: "pk_test",
    fetch: async (url, init) => {
      seen.push({ url: String(url), init: init! });
      return respond();
    },
  });
  return { client, seen };
}
const json = (body: unknown, init: ResponseInit = {}, cookies: string[] = []) => {
  const h = new Headers({ "content-type": "application/json" });
  cookies.forEach((c) => h.append("set-cookie", c));
  return new Response(JSON.stringify(body), { status: 200, ...init, headers: h });
};
const hdr = (s: Seen) => s.init.headers as Record<string, string>;

describe("AuthBackendClient requests", () => {
  it("calls the documented endpoints with apikey and the backend's own Origin", async () => {
    const { client, seen } = setup(() => json({}));
    await client.signUp({ email: "a@b.co", password: "pw123456", name: "a", callbackURL: "https://app.example.com/login?verified=1" });
    await client.signInEmail({ email: "a@b.co", password: "pw123456" });
    await client.sendOtp({ cookie: "t=1" });
    await client.verifyOtp({ code: "123456", cookie: "t=1" });
    await client.resendVerificationEmail({ email: "a@b.co" });
    await client.signOut({ cookie: "s=1" });
    await client.changePassword({ currentPassword: "old", newPassword: "newpw1234", cookie: "s=1" });
    await client.getToken({ cookie: "s=1" });
    expect(seen.map((s) => `${s.init.method} ${s.url}`)).toEqual([
      "POST https://abc.backend.example.com/auth/sign-up/email",
      "POST https://abc.backend.example.com/auth/sign-in/email",
      "POST https://abc.backend.example.com/auth/two-factor/send-otp",
      "POST https://abc.backend.example.com/auth/two-factor/verify-otp",
      "POST https://abc.backend.example.com/auth/send-verification-email",
      "POST https://abc.backend.example.com/auth/sign-out",
      "POST https://abc.backend.example.com/auth/change-password",
      "GET https://abc.backend.example.com/auth/token",
    ]);
    for (const s of seen) {
      expect(hdr(s).apikey).toBe("pk_test");
      expect(hdr(s).origin).toBe("https://abc.backend.example.com");
    }
    expect(hdr(seen[3]).cookie).toBe("t=1");
    expect(hdr(seen[0]).cookie).toBeUndefined();
  });

  it("never sends trustDevice or revokeOtherSessions", async () => {
    const { client, seen } = setup(() => json({}));
    await client.sendOtp({});
    await client.verifyOtp({ code: "1" });
    await client.changePassword({ currentPassword: "a", newPassword: "b" });
    for (const s of seen) expect(String(s.init.body)).not.toMatch(/trustDevice|revokeOtherSessions/);
    expect(JSON.parse(String(seen[1].init.body))).toEqual({ code: "1" });
    expect(JSON.parse(String(seen[2].init.body))).toEqual({ currentPassword: "a", newPassword: "b" });
  });
});

describe("AuthBackendClient responses", () => {
  it("returns Set-Cookie lines by name without knowing the names", async () => {
    const { client } = setup(() => json({ twoFactorRedirect: true }, {}, ["__Host-x.two_factor=abc.def; Path=/; Max-Age=600; HttpOnly", "other=1; Path=/"]));
    const r = await client.signInEmail({ email: "a@b.co", password: "p" });
    expect(r.ok && r.data.twoFactorRedirect).toBe(true);
    expect(r.setCookies.map((c) => [c.name, c.value])).toEqual([["__Host-x.two_factor", "abc.def"], ["other", "1"]]);
    expect(r.setCookies[0].maxAge).toBe(600);
    expect(toCookieHeader(r.setCookies)).toBe("__Host-x.two_factor=abc.def; other=1");
  });

  it("maps an error body to code, message and retryAfter", async () => {
    const { client } = setup(() => json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "bad" }, { status: 401 }));
    const r = await client.signInEmail({ email: "a@b.co", password: "p" });
    expect(r).toMatchObject({ ok: false, status: 401, code: "INVALID_EMAIL_OR_PASSWORD", message: "bad" });
    const t = setup(() => new Response("{}", { status: 429, headers: { "retry-after": "12" } }));
    expect(await t.client.signInEmail({ email: "a", password: "p" })).toMatchObject({ ok: false, status: 429, retryAfterSeconds: 12 });
  });

  it("returns the token from GET /auth/token", async () => {
    const { client } = setup(() => json({ token: "jwt.value" }));
    const r = await client.getToken({ cookie: "s=1" });
    expect(r.ok && r.data.token).toBe("jwt.value");
  });

  it("tolerates a non-JSON error body", async () => {
    const { client } = setup(() => new Response("<html>", { status: 502 }));
    expect(await client.signOut({})).toMatchObject({ ok: false, status: 502, code: undefined });
  });
});

describe("cookie helpers", () => {
  it("keeps '=' inside values and drops expired or empty cookies", () => {
    expect(parseSetCookie("a=b=c; Path=/").value).toBe("b=c");
    const cookies = ["a=1", "b=2", "a=; Max-Age=0", "c=3; Expires=Thu, 01 Jan 1970 00:00:00 GMT"].map(parseSetCookie);
    expect(toCookieHeader(cookies)).toBe("b=2");
  });
});

describe("fake AuthBackendClient", () => {
  it("returns scripted results and records calls", async () => {
    const fake = createFakeAuthBackendClient({
      signInEmail: { ok: true, status: 200, data: { twoFactorRedirect: true }, setCookies: [parseSetCookie("tf=1")] },
      verifyOtp: (i) => (i.code === "000000" ? { ok: true, status: 200, data: {}, setCookies: [] } : { ok: false, status: 400, code: "INVALID_CODE", setCookies: [] }),
    });
    expect((await fake.signInEmail({ email: "a", password: "b" })).ok).toBe(true);
    expect(await fake.verifyOtp({ code: "1" })).toMatchObject({ ok: false, code: "INVALID_CODE" });
    expect((await fake.verifyOtp({ code: "000000" })).ok).toBe(true);
    expect((await fake.signOut({})).ok).toBe(true);
    expect(fake.calls.map((c) => c.method)).toEqual(["signInEmail", "verifyOtp", "verifyOtp", "signOut"]);
  });
});
