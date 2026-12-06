import { describe, expect, it } from "vitest";
import { route } from "../app/api/auth/_shared";
import { handleSignIn } from "../app/api/auth/_handlers";
import { formatAccessLog } from "../lib/accessLog";
import { protectedRoute } from "../lib/protectedRoute";
import { fakeAuth } from "./api/helpers";
import { fail, makeEnv, ok } from "./auth/helpers";

const SECRETS = [
  "secret-pw-123", "654321", "msg-body-text", "verify-token-abc", "tf-secret", "session-secret-value",
  "ticket-secret-value", "jwt-alice", "set-cookie-secret", "bearer-secret",
];
const KEYS = ["method", "path", "requestId", "status", "time"];

function expectClean(lines: string[]): void {
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    for (const s of SECRETS) expect(line).not.toContain(s);
    expect(Object.keys(JSON.parse(line)).sort()).toEqual(KEYS);
  }
}

describe("formatAccessLog (task 11.2)", () => {
  it("has time, method, path, status, requestId and drops query and fragment", () => {
    const line = formatAccessLog({ now: new Date("2027-01-01T00:00:00Z"), method: "GET", url: "https://x.test/login?token=verify-token-abc#frag", status: 200, requestId: "r1" });
    expect(JSON.parse(line)).toEqual({ time: "2027-01-01T00:00:00.000Z", method: "GET", path: "/login", status: 200, requestId: "r1" });
  });
});

describe("access log wiring never records secrets", () => {
  const dirty = (url: string, body: unknown): Request =>
    new Request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "ticket=ticket-secret-value; better-auth.session_token=session-secret-value",
        authorization: "Bearer bearer-secret",
      },
      body: JSON.stringify(body),
    });

  it("protectedRoute: success, 401 and 500", async () => {
    const lines: string[] = [];
    const base = { ...fakeAuth({ alice: { enrolled: true } }), accessLog: (l: string) => void lines.push(l) };
    const okRoute = protectedRoute(async () => new Response(JSON.stringify({ message: "msg-body-text" }), { status: 200, headers: { "set-cookie": "a=set-cookie-secret" } }), base);
    const boom = protectedRoute(async () => { throw new Error("msg-body-text"); }, base);
    const body = { content: "msg-body-text", password: "secret-pw-123" };
    const withAlice = (u: string) => { const r = dirty(u, body); r.headers.set("cookie", "s=alice; x=session-secret-value"); return r; };
    expect((await okRoute(withAlice("http://localhost/api/conversations/c1/messages?code=654321"))).status).toBe(200);
    expect((await okRoute(dirty("http://localhost/api/conversations?code=654321", body))).status).toBe(401);
    expect((await boom(withAlice("http://localhost/api/x"))).status).toBe(500);
    expectClean(lines);
    expect(lines.map((l) => JSON.parse(l).status)).toEqual([200, 401, 500]);
    expect(JSON.parse(lines[0]!).path).toBe("/api/conversations/c1/messages");
  });

  it("auth route adapter: sign-in with password, cookies and query; also a thrown handler", async () => {
    const env = makeEnv({ signInEmail: ok({ twoFactorRedirect: true }, ["better-auth.two_factor=tf-secret; Path=/; Max-Age=600"]), sendOtp: ok({ status: true }) });
    const lines: string[] = [];
    const deps = { ...env.deps, accessLog: (l: string) => void lines.push(l) };
    const signIn = route(handleSignIn, () => deps);
    const res = await signIn(dirty("https://app.example.com/api/auth/sign-in?token=verify-token-abc", { email: "a@example.com", password: "secret-pw-123" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("ticket=");
    const bad = route(async () => { throw new Error("secret-pw-123"); }, () => deps);
    expect((await bad(dirty("https://app.example.com/api/auth/x", {}))).status).toBe(500);
    const refused = route(handleSignIn, () => ({ ...deps, client: { ...deps.client, signInEmail: async () => fail(401, "INVALID_EMAIL_OR_PASSWORD") } }));
    expect((await refused(dirty("https://app.example.com/api/auth/sign-in", { email: "a@example.com", password: "secret-pw-123" }))).status).toBe(401);
    expectClean(lines);
    expect(lines.map((l) => JSON.parse(l).status)).toEqual([200, 500, 401]);
    // One id per request.
    expect(new Set(lines.map((l) => JSON.parse(l).requestId)).size).toBe(3);
  });

  it("a throwing sink does not break the response", async () => {
    const r = protectedRoute(async () => new Response("ok"), { ...fakeAuth({ alice: { enrolled: true } }), accessLog: () => { throw new Error("disk full"); } });
    const q = new Request("http://localhost/x", { headers: { cookie: "s=alice" } });
    expect((await r(q)).status).toBe(200);
  });
});
