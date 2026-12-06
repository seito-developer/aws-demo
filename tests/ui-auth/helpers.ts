import type { ApiResult, AuthApi } from "../../lib/authApi";

export type Call = { method: keyof AuthApi; args: unknown[] };

/** Fake AuthApi: each method answers from `script` (or a queue) and records its calls. */
export function fakeApi(script: Partial<Record<keyof AuthApi, ApiResult | ApiResult[]>> = {}): AuthApi & { calls: Call[] } {
  const calls: Call[] = [];
  const answer = (method: keyof AuthApi, args: unknown[]): Promise<ApiResult> => {
    calls.push({ method, args });
    const s = script[method];
    const r = Array.isArray(s) ? s.shift() : s;
    return Promise.resolve(r ?? { status: 200, body: {} });
  };
  const names: (keyof AuthApi)[] = ["signUp", "verificationEmail", "signIn", "verifyCode", "resendCode", "signOut", "changePassword"];
  const api = { calls } as AuthApi & { calls: Call[] };
  for (const n of names) (api as unknown as Record<string, unknown>)[n] = (...args: unknown[]) => answer(n, args);
  return api;
}

export const res = (status: number, body: Record<string, unknown> = {}): ApiResult => ({ status, body });
