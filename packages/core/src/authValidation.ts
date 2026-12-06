// Requirement 8.1, 8.6, 10.3, 10.5
export const MIN_PASSWORD_LENGTH = 8;

// shortcut: ASCII 寄りの簡易形式検査（local@domain.tld、空白なし）。実在確認はメール確認が担う。厳密化が要るなら RFC 5322 準拠に置き換える
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export type SignUpReason = "invalid_email" | "password_too_short";
export type PasswordChangeReason = "current_required" | "password_too_short";

export type SignUpValidation = { ok: true } | { ok: false; reasons: SignUpReason[] };
export type PasswordChangeValidation =
  | { ok: true }
  | { ok: false; reasons: PasswordChangeReason[] };

// 文字数は Unicode コードポイント数で数える（絵文字を 2 文字扱いにしない）
function charCount(s: string): number {
  return Array.from(s).length;
}

export function validateSignUp(email: string, password: string): SignUpValidation {
  const reasons: SignUpReason[] = [];
  if (!EMAIL_PATTERN.test(email)) reasons.push("invalid_email");
  if (charCount(password) < MIN_PASSWORD_LENGTH) reasons.push("password_too_short");
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}

export function validatePasswordChange(input: {
  current: string;
  next: string;
}): PasswordChangeValidation {
  const reasons: PasswordChangeReason[] = [];
  if (input.current.length === 0) reasons.push("current_required");
  if (charCount(input.next) < MIN_PASSWORD_LENGTH) reasons.push("password_too_short");
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
