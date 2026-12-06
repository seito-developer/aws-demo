import { VERIFICATION_CODE_TTL_SECONDS } from "./authConstants";

// 暫定: プラットフォームのエラーコード名は未確定事項 6（local run で確認）まで未検証。
export const CREDENTIAL_FAILURE_CODES: readonly string[] = [
  "INVALID_EMAIL_OR_PASSWORD",
  "USER_NOT_FOUND",
  "INVALID_PASSWORD",
  "CREDENTIAL_ACCOUNT_NOT_FOUND",
];

export const CREDENTIAL_FAILURE_MESSAGE = "メールアドレスまたはパスワードが正しくありません。";
const LOCKED_MESSAGE = "アカウントがロックされています。しばらく待ってからやり直してください。";
const UNKNOWN_MESSAGE = "サインインできませんでした。時間をおいてやり直してください。";

// Requirement 8.17
export function mapAuthError(code: string): { message: string } {
  if (code === "LOCKED") return { message: LOCKED_MESSAGE };
  if (CREDENTIAL_FAILURE_CODES.includes(code)) return { message: CREDENTIAL_FAILURE_MESSAGE };
  return { message: UNKNOWN_MESSAGE };
}

export type SecondStepErrorView = {
  message: string;
  restartSignIn: boolean;
  canResend: boolean;
};

const CODE_MINUTES = VERIFICATION_CODE_TTL_SECONDS / 60;

// Requirement 8.11, 8.12, 8.14
export function mapSecondStepError(code: string): SecondStepErrorView {
  switch (code) {
    case "INVALID_CODE":
      return { message: "確認コードが正しくありません。", restartSignIn: false, canResend: true };
    case "OTP_HAS_EXPIRED":
      return {
        message: `確認コードの有効期限（${CODE_MINUTES}分）が切れました。コードを再送してください。`,
        restartSignIn: false,
        canResend: true,
      };
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return {
        message: "誤入力が上限に達しました。サインインの最初からやり直してください。",
        restartSignIn: true,
        canResend: false,
      };
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return {
        message: "アカウントが一時的にロックされています。しばらく待ってからやり直してください。",
        restartSignIn: false,
        canResend: false,
      };
    case "INVALID_TWO_FACTOR_COOKIE":
      return {
        message: "サインインの途中状態が失効しました。サインインの最初からやり直してください。",
        restartSignIn: true,
        canResend: false,
      };
    default:
      return {
        message: "確認できませんでした。サインインの最初からやり直してください。",
        restartSignIn: true,
        canResend: false,
      };
  }
}
