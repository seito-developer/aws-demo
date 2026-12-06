// Handlers of the public /api/auth/* routes (tasks 8.2-8.5). Plain functions: (Request, deps) => Response.
// PROVISIONAL (spec unknown 6): error code names, the twoFactorRedirect cookie hand-over and
// EMAIL_NOT_VERIFIED behaviour are coded as the tasks say and not verified against a running backend.
import {
  CREDENTIAL_FAILURE_CODES,
  RESEND_COOLDOWN_MS,
  evaluateResend,
  mapAuthError,
  mapSecondStepError,
  publicNotice,
  validateSignUp,
  type TicketPayload,
} from "@app/core";
import type { AuthFailure } from "../../../lib/authBackendClient";
import {
  cookieHeader,
  findSessionCookie,
  liveCookies,
  readTicket,
  sessionSetCookie,
  ticketClearCookie,
  ticketSetCookie,
} from "../../../lib/authCookies";
import {
  BACKEND_ERROR_MESSAGE,
  BAD_REQUEST_MESSAGE,
  RATE_LIMITED_MESSAGE,
  RESTART_MESSAGE,
  errorJson,
  hashEmail,
  json,
  logError,
  readJsonBody,
  str,
  type AuthRouteDeps,
} from "./_shared";

/** Platform 429: pass `retryAfter` on, never retry. */
function rateLimited(failure: AuthFailure, cookies: string[] = []): Response {
  return errorJson(429, "rate_limited", RATE_LIMITED_MESSAGE, {}, cookies, failure.retryAfterSeconds);
}

function backendError(deps: AuthRouteDeps, where: string, failure: Pick<AuthFailure, "status" | "code">, cookies: string[] = []): Response {
  logError(deps, `auth_backend_error:${where}`, { status: failure.status, platformCode: failure.code });
  return errorJson(502, "backend_error", BACKEND_ERROR_MESSAGE, {}, cookies);
}

// ---- 8.2 -------------------------------------------------------------------------------

export async function handleSignUp(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const body = await readJsonBody(request);
  const email = str(body, "email");
  const password = str(body, "password");
  if (email === undefined || password === undefined) return errorJson(400, "bad_request", BAD_REQUEST_MESSAGE);
  const checked = validateSignUp(email, password);
  if (!checked.ok) return errorJson(400, "invalid_input", BAD_REQUEST_MESSAGE, { reasons: checked.reasons });

  const res = await deps.client.signUp({
    email,
    password,
    name: email.split("@")[0] ?? email,
    callbackURL: `${new URL(request.url).origin}/login?verified=1`,
  });
  if (!res.ok) {
    if (res.status === 429) return rateLimited(res);
    if (res.status >= 500) return backendError(deps, "sign_up", res);
    // Any other failure (for example "already registered") looks exactly like success (Requirement 8.5).
    logError(deps, "auth_backend_error:sign_up_hidden", { status: res.status, platformCode: res.code });
  }
  return json(publicNotice("sign_up", false));
}

export async function handleVerificationEmail(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const body = await readJsonBody(request);
  const email = str(body, "email");
  if (email === undefined) return errorJson(400, "bad_request", BAD_REQUEST_MESSAGE);
  const checked = validateSignUp(email, "x".repeat(8));
  if (!checked.ok) return errorJson(400, "invalid_input", BAD_REQUEST_MESSAGE, { reasons: checked.reasons });

  const res = await deps.client.resendVerificationEmail({ email, callbackURL: `${new URL(request.url).origin}/login?verified=1` });
  if (!res.ok) {
    if (res.status === 429) return rateLimited(res);
    if (res.status >= 500) return backendError(deps, "verification_email", res);
    logError(deps, "auth_backend_error:verification_email_hidden", { status: res.status, platformCode: res.code });
  }
  return json(publicNotice("verification_email_resend", false));
}

// ---- 8.3 -------------------------------------------------------------------------------

export async function handleSignIn(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const body = await readJsonBody(request);
  const email = str(body, "email");
  const password = str(body, "password");
  if (!email || !password) return errorJson(400, "bad_request", BAD_REQUEST_MESSAGE);

  const lockedBody = () => errorJson(429, "locked", mapAuthError("LOCKED").message);
  if (await deps.loginAttempts.isLocked(email, deps.now())) return lockedBody();

  // `trustDevice` is never passed (the client has no such parameter).
  const res = await deps.client.signInEmail({ email, password });

  if (!res.ok) {
    if (res.status === 429) return rateLimited(res);
    if (res.code === "EMAIL_NOT_VERIFIED") {
      // The password was right: count it as a success, issue no session, resend the confirmation mail.
      await deps.loginAttempts.record(email, deps.now(), true);
      const resend = await deps.client.resendVerificationEmail({ email, callbackURL: `${new URL(request.url).origin}/login?verified=1` });
      if (!resend.ok && resend.status === 429) return rateLimited(resend);
      return errorJson(403, "EMAIL_NOT_VERIFIED", "メールアドレスの確認が必要です。確認メールを再送しました。メールのリンクを開いてからサインインしてください。");
    }
    if (res.code !== undefined && CREDENTIAL_FAILURE_CODES.includes(res.code)) {
      const rec = await deps.loginAttempts.record(email, deps.now(), false);
      if (rec.rejected) return lockedBody();
      return errorJson(401, "invalid_credentials", mapAuthError(res.code).message);
    }
    if (res.status >= 500 || res.code === undefined) return backendError(deps, "sign_in", res);
    // Unknown platform code: not counted as a password failure.
    logError(deps, "auth_backend_error:sign_in_unmapped", { status: res.status, platformCode: res.code });
    return errorJson(res.status >= 400 && res.status < 500 ? 401 : 502, "sign_in_failed", mapAuthError(res.code).message);
  }

  // The password step passed.
  const rec = await deps.loginAttempts.record(email, deps.now(), true);
  if (rec.rejected) return lockedBody();

  const emailHash = hashEmail(email);
  let payload: TicketPayload;
  let sendCookie: string;
  if (res.data.twoFactorRedirect === true) {
    const cookies = liveCookies(res.setCookies);
    if (cookies.length === 0) return backendError(deps, "sign_in_no_two_factor_cookie", res);
    payload = { emailHash, kind: "second_step", twoFactorCookies: cookies };
    sendCookie = cookieHeader(cookies);
  } else {
    const session = findSessionCookie(res.setCookies);
    if (!session) return backendError(deps, "sign_in_no_session", res);
    // First sign-in: the session is NOT handed to the browser. It goes into the ticket.
    payload = { emailHash, kind: "enrollment", pendingSession: { name: session.name, value: session.value } };
    sendCookie = `${session.name}=${session.value}`;
  }

  const sent = await deps.client.sendOtp({ cookie: sendCookie });
  if (!sent.ok) {
    if (sent.status === 429) return rateLimited(sent);
    return backendError(deps, "send_otp", sent);
  }
  const nowMs = deps.now();
  await deps.sends.markSentByHash(emailHash, nowMs);
  return json({ step: "code", resendAvailableAt: nowMs + RESEND_COOLDOWN_MS }, 200, [ticketSetCookie(payload, deps.ticketKey, nowMs, deps.randomIv)]);
}

// ---- 8.4 -------------------------------------------------------------------------------

function ticketCookieHeader(payload: TicketPayload): string | undefined {
  if (payload.kind === "second_step") return payload.twoFactorCookies ? cookieHeader(payload.twoFactorCookies) : undefined;
  return payload.pendingSession ? `${payload.pendingSession.name}=${payload.pendingSession.value}` : undefined;
}

function restartResponse(): Response {
  return errorJson(401, "ticket_invalid", RESTART_MESSAGE, { restartSignIn: true, canResend: false }, [ticketClearCookie()]);
}

/** User id from a verify-otp body, else from the `sub` of the JWT the backend gives for this session (decoded, not verified: it came from our own server-side call). */
async function userIdFor(deps: AuthRouteDeps, data: Record<string, unknown>, cookie: string): Promise<string | undefined> {
  const user = data.user;
  if (user && typeof user === "object" && typeof (user as { id?: unknown }).id === "string") return (user as { id: string }).id;
  const tok = await deps.client.getToken({ cookie });
  if (!tok.ok || typeof tok.data.token !== "string") return undefined;
  try {
    const payload = JSON.parse(Buffer.from(tok.data.token.split(".")[1] ?? "", "base64url").toString("utf8")) as { sub?: unknown };
    return typeof payload.sub === "string" ? payload.sub : undefined;
  } catch {
    return undefined;
  }
}

export async function handleSecondStepVerify(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const opened = readTicket(request, deps.ticketKey, deps.now());
  if (!opened.ok) return restartResponse();
  const body = await readJsonBody(request);
  const code = str(body, "code")?.trim();
  if (!code) return errorJson(400, "bad_request", BAD_REQUEST_MESSAGE);
  const cookie = ticketCookieHeader(opened.payload);
  if (!cookie) return restartResponse();

  const res = await deps.client.verifyOtp({ code, cookie });
  if (!res.ok) {
    // The platform sends its lock as 429 too; that one keeps the lock message.
    if (res.status === 429 && res.code !== "ACCOUNT_TEMPORARILY_LOCKED") return rateLimited(res);
    // A wrong code is NOT counted in login_attempts (Requirement 8.23: the platform locks it separately).
    const view = mapSecondStepError(res.code ?? "");
    const clear = view.restartSignIn ? [ticketClearCookie()] : [];
    if (res.code === undefined || res.status >= 500) logError(deps, "auth_backend_error:verify_otp", { status: res.status });
    return errorJson(
      res.code === "ACCOUNT_TEMPORARILY_LOCKED" ? 429 : 400,
      res.code ?? "verify_failed",
      view.message,
      { restartSignIn: view.restartSignIn, canResend: view.canResend },
      clear,
      res.code === "ACCOUNT_TEMPORARILY_LOCKED" ? res.retryAfterSeconds : undefined,
    );
  }

  // The session cookie: from this response, else (enrollment) the one sealed in the ticket.
  const fromResponse = findSessionCookie(res.setCookies);
  const session = fromResponse
    ? { name: fromResponse.name, value: fromResponse.value, maxAge: fromResponse.maxAge }
    : opened.payload.kind === "enrollment" && opened.payload.pendingSession
      ? opened.payload.pendingSession
      : undefined;
  if (!session) return backendError(deps, "verify_otp_no_session", res, [ticketClearCookie()]);

  const userId = await userIdFor(deps, res.data, `${session.name}=${session.value}`);
  if (!userId) return backendError(deps, "verify_otp_no_user", res, [ticketClearCookie()]);
  await deps.security.markEnrolled(userId);
  return json({ ok: true }, 200, [sessionSetCookie(session, deps.secure), ticketClearCookie()]);
}

// ---- 8.5 -------------------------------------------------------------------------------

export async function handleSecondStepResend(request: Request, deps: AuthRouteDeps): Promise<Response> {
  const opened = readTicket(request, deps.ticketKey, deps.now());
  // No ticket at all: the same public answer as for any address (Requirement 8.18).
  if (!opened.ok && opened.reason === "missing") return json(publicNotice("second_step_resend", false));
  if (!opened.ok) return restartResponse();

  const cookie = ticketCookieHeader(opened.payload);
  if (!cookie) return restartResponse();
  const nowMs = deps.now();
  const last = await deps.sends.getLastSentAtByHash(opened.payload.emailHash);
  const decision = evaluateResend(last, nowMs);
  if (!decision.allowed) {
    return errorJson(429, "resend_too_soon", `確認コードは${decision.remainingSeconds}秒後に再送できます。`, { remainingSeconds: decision.remainingSeconds });
  }

  const sent = await deps.client.sendOtp({ cookie });
  if (!sent.ok) {
    if (sent.status === 429) return rateLimited(sent);
    return backendError(deps, "resend_otp", sent);
  }
  await deps.sends.markSentByHash(opened.payload.emailHash, nowMs);
  return json({ ...publicNotice("second_step_resend", true), resendAvailableAt: nowMs + RESEND_COOLDOWN_MS });
}
