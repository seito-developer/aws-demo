// Requirement 8.2, 8.3, 8.12, 8.14, 8.15
// 有効期間と誤入力の上限そのものは Auth_Service が強制する。ここは表示と判定にだけ使う。
export const VERIFICATION_CODE_TTL_SECONDS = 180;
export const VERIFICATION_LINK_TTL_SECONDS = 600;
export const SECOND_STEP_MAX_WRONG_CODES = 5;
export const RESEND_COOLDOWN_MS = 60000;
