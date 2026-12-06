// Browser-side helper for the app's own /api/auth/* routes. It never calls the Amplify backend.
// The ticket and session cookies are HttpOnly: this file neither reads nor sets them, and keeps no password.
export type AuthBody = Record<string, unknown>;
/** `status` 0 means the request did not reach the server. */
export type ApiResult = { status: number; body: AuthBody };
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

export type AuthApi = {
  signUp(email: string, password: string): Promise<ApiResult>;
  verificationEmail(email: string): Promise<ApiResult>;
  signIn(email: string, password: string): Promise<ApiResult>;
  verifyCode(code: string): Promise<ApiResult>;
  resendCode(): Promise<ApiResult>;
  signOut(): Promise<ApiResult>;
  changePassword(currentPassword: string, newPassword: string): Promise<ApiResult>;
};

export function createAuthApi(fetcher: Fetcher = (input, init) => fetch(input, init)): AuthApi {
  async function post(path: string, body?: AuthBody): Promise<ApiResult> {
    try {
      const res = await fetcher(`/api/auth/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify(body ?? {}),
      });
      let parsed: unknown;
      try {
        parsed = await res.json();
      } catch {
        parsed = undefined;
      }
      return { status: res.status, body: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as AuthBody) : {} };
    } catch {
      return { status: 0, body: {} };
    }
  }
  return {
    signUp: (email, password) => post("sign-up", { email, password }),
    verificationEmail: (email) => post("verification-email", { email }),
    signIn: (email, password) => post("sign-in", { email, password }),
    verifyCode: (code) => post("second-step/verify", { code }),
    resendCode: () => post("second-step/resend"),
    signOut: () => post("sign-out"),
    changePassword: (currentPassword, newPassword) => post("password", { currentPassword, newPassword }),
  };
}

/** `error` is `{code,message}` on the auth routes and a plain string on protectedRoute 401s. */
export function errorCode(body: AuthBody): string | undefined {
  const e = body.error;
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string") return (e as { code: string }).code;
  return undefined;
}

export function errorMessage(body: AuthBody): string | undefined {
  const e = body.error;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  return undefined;
}

export function numberField(body: AuthBody, key: string): number | undefined {
  const v = body[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
