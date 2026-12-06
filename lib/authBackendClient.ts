// Server-side only. Thin wrapper over the Amplify backend's /auth endpoints (BetterAuth).
// Every call sends `apikey` (publishable key) and `Origin` (the backend's own origin, a trusted origin).
// Cookie names are never hard-coded: Set-Cookie lines are returned as the backend sent them.
// `trustDevice` and `revokeOtherSessions` are never sent.

export type SetCookie = {
  name: string;
  value: string;
  /** The full Set-Cookie line. */
  raw: string;
  maxAge?: number;
  expires?: Date;
};

export type AuthSuccess<T> = { ok: true; status: number; data: T; setCookies: SetCookie[] };
export type AuthFailure = {
  ok: false;
  status: number;
  /** Platform error code, e.g. INVALID_EMAIL_OR_PASSWORD, EMAIL_NOT_VERIFIED, INVALID_CODE. */
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
  setCookies: SetCookie[];
};
export type AuthResult<T> = AuthSuccess<T> | AuthFailure;

/** `cookie` is the Cookie header value to send (e.g. built with `toCookieHeader`). */
type WithCookie = { cookie?: string };

export type SignInData = { twoFactorRedirect?: boolean; token?: string | null; user?: { id: string; email?: string } | null };

export interface AuthBackendClient {
  signUp(input: { email: string; password: string; name: string; callbackURL?: string }): Promise<AuthResult<Record<string, unknown>>>;
  signInEmail(input: { email: string; password: string }): Promise<AuthResult<SignInData>>;
  sendOtp(input: WithCookie): Promise<AuthResult<{ status?: boolean }>>;
  verifyOtp(input: WithCookie & { code: string }): Promise<AuthResult<Record<string, unknown>>>;
  resendVerificationEmail(input: { email: string; callbackURL?: string }): Promise<AuthResult<Record<string, unknown>>>;
  signOut(input: WithCookie): Promise<AuthResult<Record<string, unknown>>>;
  changePassword(input: WithCookie & { currentPassword: string; newPassword: string }): Promise<AuthResult<Record<string, unknown>>>;
  getToken(input: WithCookie): Promise<AuthResult<{ token: string }>>;
}

/** Cookie request header from Set-Cookie lines: skips empty and expired (Max-Age <= 0 / past Expires) cookies. */
export function toCookieHeader(setCookies: SetCookie[], now: Date = new Date()): string {
  const live = new Map<string, string>();
  for (const c of setCookies) {
    const dead = c.value === "" || (c.maxAge !== undefined && c.maxAge <= 0) || (c.expires !== undefined && c.expires <= now);
    if (dead) live.delete(c.name);
    else live.set(c.name, c.value);
  }
  return [...live].map(([n, v]) => `${n}=${v}`).join("; ");
}

export function parseSetCookie(raw: string): SetCookie {
  const [pair = "", ...attrs] = raw.split(";");
  const eq = pair.indexOf("=");
  const cookie: SetCookie = { name: (eq < 0 ? pair : pair.slice(0, eq)).trim(), value: eq < 0 ? "" : pair.slice(eq + 1).trim(), raw };
  for (const attr of attrs) {
    const i = attr.indexOf("=");
    const key = (i < 0 ? attr : attr.slice(0, i)).trim().toLowerCase();
    const val = i < 0 ? "" : attr.slice(i + 1).trim();
    if (key === "max-age" && /^-?\d+$/.test(val)) cookie.maxAge = Number(val);
    if (key === "expires") {
      const d = new Date(val);
      if (!Number.isNaN(d.getTime())) cookie.expires = d;
    }
  }
  return cookie;
}

export type AuthBackendClientOptions = {
  /** The backend's own endpoint, e.g. https://<backend>. `/auth` is appended. */
  backendUrl: string;
  publishableKey: string;
  fetch?: typeof fetch;
};

export function createAuthBackendClient(options: AuthBackendClientOptions): AuthBackendClient {
  const base = options.backendUrl.replace(/\/+$/, "");
  const origin = new URL(base).origin;
  const doFetch = options.fetch ?? fetch;

  async function call<T>(method: "GET" | "POST", path: string, body?: Record<string, unknown>, cookie?: string): Promise<AuthResult<T>> {
    const headers: Record<string, string> = { apikey: options.publishableKey, origin };
    if (body) headers["content-type"] = "application/json";
    if (cookie) headers.cookie = cookie;
    const res = await doFetch(`${base}/auth${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const setCookies = res.headers.getSetCookie().map(parseSetCookie);
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      const parsed: unknown = text ? JSON.parse(text) : {};
      if (parsed && typeof parsed === "object") json = parsed as Record<string, unknown>;
    } catch {
      // Non-JSON body: keep the status only.
    }
    if (res.ok) return { ok: true, status: res.status, data: json as T, setCookies };
    const headerRetry = Number(res.headers.get("retry-after"));
    const bodyRetry = typeof json.retryAfter === "number" ? json.retryAfter : undefined;
    return {
      ok: false,
      status: res.status,
      code: typeof json.code === "string" ? json.code : undefined,
      message: typeof json.message === "string" ? json.message : undefined,
      retryAfterSeconds: bodyRetry ?? (Number.isFinite(headerRetry) && headerRetry > 0 ? headerRetry : undefined),
      setCookies,
    };
  }

  return {
    signUp: ({ email, password, name, callbackURL }) => call("POST", "/sign-up/email", { email, password, name, ...(callbackURL ? { callbackURL } : {}) }),
    signInEmail: ({ email, password }) => call("POST", "/sign-in/email", { email, password }),
    sendOtp: ({ cookie }) => call("POST", "/two-factor/send-otp", {}, cookie),
    verifyOtp: ({ code, cookie }) => call("POST", "/two-factor/verify-otp", { code }, cookie),
    resendVerificationEmail: ({ email, callbackURL }) => call("POST", "/send-verification-email", { email, ...(callbackURL ? { callbackURL } : {}) }),
    signOut: ({ cookie }) => call("POST", "/sign-out", {}, cookie),
    changePassword: ({ currentPassword, newPassword, cookie }) => call("POST", "/change-password", { currentPassword, newPassword }, cookie),
    getToken: ({ cookie }) => call("GET", "/token", undefined, cookie),
  };
}
