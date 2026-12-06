// Helpers for tests that run against `aws amplifygen3 local run` (backend + Mailpit).
// Set LOCAL_STACK_URL (e.g. http://localhost:3001) and LOCAL_MAIL_URL (Mailpit, e.g. http://localhost:8026).
// Without LOCAL_STACK_URL the integration tests are skipped, so `pnpm test` needs no Docker.

export const BACKEND_URL = process.env.LOCAL_STACK_URL ?? "";
export const MAIL_URL = process.env.LOCAL_MAIL_URL ?? "http://localhost:8025";
export const PUBLISHABLE_KEY = process.env.LOCAL_STACK_PUBLISHABLE_KEY ?? "hpk_v1.local";
/** The Next app (`next dev`) for app-route checks. Optional. */
export const APP_URL = process.env.LOCAL_APP_URL ?? "";

const headers = (): Record<string, string> => ({
  apikey: PUBLISHABLE_KEY,
  origin: new URL(BACKEND_URL).origin,
  "content-type": "application/json",
});

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Cookie header from Set-Cookie lines (drops empty values). */
export function cookieHeader(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0] ?? "")
    .filter((p) => p.includes("=") && !p.endsWith("="))
    .join("; ");
}

export async function backendPost(path: string, body: unknown, cookie?: string): Promise<Response> {
  return fetch(`${BACKEND_URL}/auth${path}`, {
    method: "POST",
    headers: { ...headers(), ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
}

type MailSummary = { ID: string; Subject: string; Created: string };

/** Mail bodies sent to `email`, newest first. */
export async function mailsTo(email: string): Promise<{ subject: string; text: string; created: string }[]> {
  const list = (await (await fetch(`${MAIL_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as {
    messages?: MailSummary[];
  };
  const out: { subject: string; text: string; created: string }[] = [];
  for (const m of list.messages ?? []) {
    const d = (await (await fetch(`${MAIL_URL}/api/v1/message/${m.ID}`)).json()) as { Text: string };
    out.push({ subject: m.Subject, text: d.Text, created: m.Created });
  }
  return out;
}

export async function waitForMail(email: string, match: RegExp, count = 1): Promise<string[]> {
  for (let i = 0; i < 30; i++) {
    const texts = (await mailsTo(email)).map((m) => m.text).filter((t) => match.test(t));
    if (texts.length >= count) return texts;
    await sleep(300);
  }
  throw new Error(`no mail matching ${match} for ${email}`);
}

/** Signs up on the backend and opens the verification link from Mailpit. */
export async function signUpVerified(email: string, password: string): Promise<void> {
  const res = await backendPost("/sign-up/email", { email, password, name: "itest" });
  if (!res.ok) throw new Error(`sign-up ${res.status}`);
  const [text] = await waitForMail(email, /verify-email/);
  const link = text?.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error("no verification link");
  await fetch(link, { redirect: "manual" });
}

/** Session cookie of a direct backend sign-in (works only while two-step is not enabled for the user). */
export async function directSignIn(email: string, password: string): Promise<string> {
  const res = await backendPost("/sign-in/email", { email, password });
  if (!res.ok) throw new Error(`sign-in ${res.status}`);
  return cookieHeader(res);
}

export async function jwtFor(cookie: string): Promise<{ status: number; token?: string }> {
  const res = await fetch(`${BACKEND_URL}/auth/token`, { headers: { ...headers(), cookie } });
  const body = (await res.json().catch(() => ({}))) as { token?: string };
  return { status: res.status, token: body.token };
}

export function jwtSub(jwt: string): string {
  const payload = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as { sub: string };
  return payload.sub;
}
