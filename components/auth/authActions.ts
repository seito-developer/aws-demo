// Pure decisions for the Auth_Page forms: input checks, and what an /api/auth/* answer means for the screen.
// No React here, so it is testable without a browser. Messages never repeat a password or a code.
import { VERIFICATION_CODE_TTL_SECONDS } from "../../packages/core/src/authConstants";
import { mapSecondStepError } from "../../packages/core/src/authErrors";
import { MIN_PASSWORD_LENGTH, validateSignUp } from "../../packages/core/src/authValidation";
import { publicNotice } from "../../packages/core/src/publicNotice";
import { errorCode, errorMessage, numberField, type AuthApi, type ApiResult } from "../../lib/authApi";

export type Notice = { kind: "error" | "info" | "success"; text: string };

export const CODE_MINUTES = VERIFICATION_CODE_TTL_SECONDS / 60;
export const CODE_TTL_NOTE = `確認コードの有効期間は${CODE_MINUTES}分です。`;
export const GENERIC_ERROR = "処理できませんでした。時間をおいてやり直してください。";
export const NETWORK_ERROR = "通信できませんでした。接続を確認してやり直してください。";
export const RESTART_NOTE = "サインインの最初からやり直してください。";
export const VERIFIED_NOTE = "メールアドレスの確認が完了しました。サインインしてください。";
export const EXPIRED_LINK_NOTE = "確認リンクの有効期限が切れました。確認メールを再送してください。";
export const CODE_REQUIRED = "確認コードを入力してください。";

export function signUpReasonText(reason: "invalid_email" | "password_too_short"): string {
  return reason === "invalid_email" ? "メールアドレスの形式を確認してください。" : `パスワードは${MIN_PASSWORD_LENGTH}文字以上にしてください。`;
}

function failure(res: ApiResult): Notice {
  if (res.status === 0) return { kind: "error", text: NETWORK_ERROR };
  const text = errorMessage(res.body);
  const wait = numberField(res.body, "retryAfter");
  const base = text ?? GENERIC_ERROR;
  return { kind: "error", text: wait !== undefined && res.status === 429 ? `${base}（${wait}秒後に再試行できます）` : base };
}

export async function submitSignUp(api: AuthApi, email: string, password: string): Promise<Notice> {
  const checked = validateSignUp(email, password);
  if (!checked.ok) return { kind: "error", text: checked.reasons.map(signUpReasonText).join(" ") };
  const res = await api.signUp(email, password);
  // Same text whether or not the address exists (Requirement 8.5).
  if (res.status === 200) return { kind: "success", text: publicNotice("sign_up", false).message };
  if (res.status === 400 && Array.isArray(res.body.reasons)) {
    const reasons = res.body.reasons.filter((r): r is "invalid_email" | "password_too_short" => r === "invalid_email" || r === "password_too_short");
    if (reasons.length > 0) return { kind: "error", text: reasons.map(signUpReasonText).join(" ") };
  }
  return failure(res);
}

export async function submitVerificationEmail(api: AuthApi, email: string): Promise<Notice> {
  if (email.trim() === "") return { kind: "error", text: signUpReasonText("invalid_email") };
  const res = await api.verificationEmail(email);
  if (res.status === 200) return { kind: "success", text: publicNotice("verification_email_resend", false).message };
  return failure(res);
}

export type SignInOutcome = { next: "code"; resendAvailableAt?: number } | { next: "stay"; notice: Notice };

export async function submitSignIn(api: AuthApi, email: string, password: string): Promise<SignInOutcome> {
  if (email.trim() === "" || password === "") return { next: "stay", notice: { kind: "error", text: "メールアドレスとパスワードを入力してください。" } };
  const res = await api.signIn(email, password);
  if (res.status === 200 && res.body.step === "code") return { next: "code", resendAvailableAt: numberField(res.body, "resendAvailableAt") };
  if (res.status === 403 && errorCode(res.body) === "EMAIL_NOT_VERIFIED") {
    return { next: "stay", notice: { kind: "info", text: errorMessage(res.body) ?? "メールアドレスの確認が必要です。確認メールを再送しました。" } };
  }
  return { next: "stay", notice: failure(res) };
}

export type CodeOutcome =
  | { next: "done" }
  | { next: "restart"; notice: Notice }
  | { next: "stay"; notice: Notice; canResend: boolean };

export async function submitCode(api: AuthApi, code: string): Promise<CodeOutcome> {
  const trimmed = code.trim();
  if (trimmed === "") return { next: "stay", notice: { kind: "error", text: CODE_REQUIRED }, canResend: true };
  const res = await api.verifyCode(trimmed);
  if (res.status === 200 && res.body.ok === true) return { next: "done" };
  if (res.status === 0) return { next: "stay", notice: { kind: "error", text: NETWORK_ERROR }, canResend: true };
  const code_ = errorCode(res.body) ?? "";
  // Ticket gone or tampered (401): back to the first step (Requirement 8.14).
  if (res.status === 401) return { next: "restart", notice: { kind: "error", text: errorMessage(res.body) ?? RESTART_NOTE } };
  if (res.status === 429) return { next: "stay", notice: failure(res), canResend: false };
  if (res.status === 400 || res.status === 403) {
    const view = mapSecondStepError(code_);
    const restart = res.body.restartSignIn === true || view.restartSignIn;
    if (restart) return { next: "restart", notice: { kind: "error", text: view.message } };
    return { next: "stay", notice: { kind: "error", text: view.message }, canResend: res.body.canResend !== false && view.canResend };
  }
  return { next: "stay", notice: failure(res), canResend: true };
}

export type ResendOutcome =
  | { next: "sent"; notice: Notice; resendAvailableAt?: number }
  | { next: "wait"; notice: Notice; resendAvailableAt: number }
  | { next: "restart"; notice: Notice }
  | { next: "stay"; notice: Notice };

export async function submitResend(api: AuthApi, nowMs: number): Promise<ResendOutcome> {
  const res = await api.resendCode();
  if (res.status === 200) {
    return {
      next: "sent",
      notice: { kind: "success", text: publicNotice("second_step_resend", false).message },
      resendAvailableAt: numberField(res.body, "resendAvailableAt"),
    };
  }
  if (res.status === 429 && errorCode(res.body) === "resend_too_soon") {
    const remaining = numberField(res.body, "remainingSeconds") ?? 60;
    return { next: "wait", notice: { kind: "info", text: errorMessage(res.body) ?? `確認コードは${remaining}秒後に再送できます。` }, resendAvailableAt: nowMs + remaining * 1000 };
  }
  if (res.status === 401) return { next: "restart", notice: { kind: "error", text: errorMessage(res.body) ?? RESTART_NOTE } };
  return { next: "stay", notice: failure(res) };
}

/** Whole seconds until `availableAtMs`, never below 0. */
export function remainingSeconds(availableAtMs: number | undefined, nowMs: number): number {
  if (availableAtMs === undefined) return 0;
  return Math.max(0, Math.ceil((availableAtMs - nowMs) / 1000));
}
