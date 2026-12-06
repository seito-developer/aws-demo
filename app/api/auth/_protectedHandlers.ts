// Handlers of the protected /api/auth/* routes (task 8.6). They run inside `protectedRoute` (lib/protectedRoute.ts),
// which returns 401 for no session or an unfinished second step before these functions are reached.
// PROVISIONAL (spec unknown 6): the platform error code for a wrong current password is not verified.
import { validatePasswordChange } from "@app/core";
import { sessionClearCookie, sessionCookieHeader, sessionCookieNames } from "../../../lib/authCookies";
import {
  BACKEND_ERROR_MESSAGE,
  BAD_REQUEST_MESSAGE,
  RATE_LIMITED_MESSAGE,
  errorJson,
  json,
  logError,
  readJsonBody,
  str,
  type AuthRouteDeps,
} from "./_shared";

export async function handleSignOut(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const res = await deps.client.signOut({ cookie: sessionCookieHeader(request) });
  // The app's session cookies are cleared in every case.
  const clears = sessionCookieNames(request).map((name) => sessionClearCookie(name, deps.secure));
  if (!res.ok) {
    logError(deps, "auth_backend_error:sign_out", { status: res.status, platformCode: res.code });
    return errorJson(res.status === 429 ? 429 : 502, "sign_out_failed", res.status === 429 ? RATE_LIMITED_MESSAGE : BACKEND_ERROR_MESSAGE, {}, clears, res.retryAfterSeconds);
  }
  return json({ ok: true }, 200, clears);
}

/** Codes that mean "the current password is wrong" (provisional; BetterAuth uses INVALID_PASSWORD). */
const WRONG_CURRENT_PASSWORD_CODES: readonly string[] = ["INVALID_PASSWORD", "INVALID_EMAIL_OR_PASSWORD"];

export async function handlePasswordChange(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const body = await readJsonBody(request);
  const current = str(body, "currentPassword");
  const next = str(body, "newPassword");
  if (current === undefined || next === undefined) return errorJson(400, "bad_request", BAD_REQUEST_MESSAGE);
  const checked = validatePasswordChange({ current, next });
  if (!checked.ok) return errorJson(400, "invalid_input", BAD_REQUEST_MESSAGE, { reasons: checked.reasons });

  // `revokeOtherSessions` is never passed, and no verification code is asked for.
  const res = await deps.client.changePassword({ cookie: sessionCookieHeader(request), currentPassword: current, newPassword: next });
  if (!res.ok) {
    if (res.code !== undefined && WRONG_CURRENT_PASSWORD_CODES.includes(res.code)) {
      return errorJson(400, "current_password_incorrect", "現在のパスワードが正しくありません。パスワードは変更されていません。");
    }
    if (res.code === "PASSWORD_TOO_SHORT") return errorJson(400, "invalid_input", BAD_REQUEST_MESSAGE, { reasons: ["password_too_short"] });
    if (res.status === 429) return errorJson(429, "rate_limited", RATE_LIMITED_MESSAGE, {}, [], res.retryAfterSeconds);
    logError(deps, "auth_backend_error:change_password", { status: res.status, platformCode: res.code });
    return errorJson(502, "backend_error", BACKEND_ERROR_MESSAGE);
  }
  return json({ ok: true, message: "パスワードを変更しました。" });
}
