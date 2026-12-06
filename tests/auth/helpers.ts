import { recordLoginAttempt, type LoginAttemptState } from "@app/core";
import type { AuthRouteDeps, SendLog } from "../../app/api/auth/_shared";
import { hashEmail } from "../../lib/loginAttemptRepository";
import { parseSetCookie } from "../../lib/authBackendClient";
import { createFakeAuthBackendClient, type FakeAuthScript } from "../../lib/fakeAuthBackendClient";

export const KEY = new Uint8Array(32).fill(7);

export type TestEnv = {
  deps: AuthRouteDeps;
  client: ReturnType<typeof createFakeAuthBackendClient>;
  clock: { now: number };
  logs: string[];
  enrolled: string[];
  sends: Map<string, number>;
  attempts: Map<string, LoginAttemptState>;
};

/** In-memory dependencies. `loginAttempts` applies the real core `recordLoginAttempt`. */
export function makeEnv(script: FakeAuthScript = {}): TestEnv {
  const client = createFakeAuthBackendClient(script);
  const clock = { now: 1_800_000_000_000 };
  const logs: string[] = [];
  const enrolled: string[] = [];
  const sends = new Map<string, number>();
  const attempts = new Map<string, LoginAttemptState>();
  const sendLog: SendLog = {
    getLastSentAtByHash: async (h) => sends.get(h),
    markSentByHash: async (h, t) => void sends.set(h, t),
  };
  const deps: AuthRouteDeps = {
    client,
    loginAttempts: {
      isLocked: async (email, now) => {
        const s = attempts.get(hashEmail(email));
        return s?.lockedUntil !== undefined && now < s.lockedUntil;
      },
      record: async (email, now, success) => {
        const h = hashEmail(email);
        const r = recordLoginAttempt(attempts.get(h) ?? { failures: [] }, now, success);
        if (!r.rejected) attempts.set(h, r.state);
        return { rejected: r.rejected };
      },
    },
    sends: sendLog,
    security: { markEnrolled: async (id) => void enrolled.push(id) },
    ticketKey: KEY,
    secure: true,
    now: () => clock.now,
    randomIv: () => new Uint8Array(12).fill(1),
    log: (l) => void logs.push(l),
    requestId: () => "req-1",
  };
  return { deps, client, clock, logs, enrolled, sends, attempts };
}

export const post = (path: string, body: unknown, cookie?: string): Request =>
  new Request(`https://app.example.com${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

/** Parsed Set-Cookie lines of a response. */
export const setCookiesOf = (res: Response) => res.headers.getSetCookie().map(parseSetCookie);

export const ok = <T>(data: T, setCookies: string[] = []) => ({ ok: true as const, status: 200, data, setCookies: setCookies.map(parseSetCookie) });
export const fail = (status: number, code?: string, extra: { retryAfterSeconds?: number; setCookies?: string[] } = {}) => ({
  ok: false as const,
  status,
  code,
  retryAfterSeconds: extra.retryAfterSeconds,
  setCookies: (extra.setCookies ?? []).map(parseSetCookie),
});

/** Cookie request header carrying the ticket from a sign-in response. */
export function ticketHeaderFrom(res: Response): string {
  const t = setCookiesOf(res).find((c) => c.name === "ticket");
  if (!t) throw new Error("no ticket cookie");
  return `ticket=${t.value}`;
}
