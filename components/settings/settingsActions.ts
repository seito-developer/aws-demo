// Pure decisions for the Settings_Page forms.
import { MIN_PASSWORD_LENGTH, validatePasswordChange } from "../../packages/core/src/authValidation";
import { errorCode, errorMessage, type AuthApi } from "../../lib/authApi";
import { GENERIC_ERROR, NETWORK_ERROR, type Notice } from "../auth/authActions";

export const PASSWORD_CHANGED = "パスワードを変更しました。";
export const CURRENT_REQUIRED = "現在のパスワードを入力してください。";
export const PASSWORD_TOO_SHORT = `新しいパスワードは${MIN_PASSWORD_LENGTH}文字以上にしてください。`;

export async function submitPasswordChange(api: AuthApi, current: string, next: string): Promise<Notice> {
  const checked = validatePasswordChange({ current, next });
  if (!checked.ok) {
    return { kind: "error", text: checked.reasons.map((r) => (r === "current_required" ? CURRENT_REQUIRED : PASSWORD_TOO_SHORT)).join(" ") };
  }
  const res = await api.changePassword(current, next);
  if (res.status === 200 && res.body.ok === true) return { kind: "success", text: PASSWORD_CHANGED };
  if (res.status === 0) return { kind: "error", text: NETWORK_ERROR };
  const code = errorCode(res.body);
  if (code === "current_password_incorrect") return { kind: "error", text: errorMessage(res.body) ?? "現在のパスワードが正しくありません。" };
  if (code === "invalid_input" && Array.isArray(res.body.reasons) && res.body.reasons.includes("password_too_short")) {
    return { kind: "error", text: PASSWORD_TOO_SHORT };
  }
  if (res.status === 401) return { kind: "error", text: "サインインの有効期限が切れました。もう一度サインインしてください。" };
  return { kind: "error", text: errorMessage(res.body) ?? GENERIC_ERROR };
}

/** `ok` true when the session is gone and the page should go to /login. */
export async function submitSignOut(api: AuthApi): Promise<{ ok: boolean; notice?: Notice }> {
  const res = await api.signOut();
  // The route clears the cookies even when the backend call failed (502), so leaving is right. Only an unreachable server stays.
  if (res.status === 0) return { ok: false, notice: { kind: "error", text: NETWORK_ERROR } };
  return { ok: true };
}
