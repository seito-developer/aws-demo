export interface RateLimitState {
  /** 受理済みのリクエスト時刻(ms) */
  timestamps: number[];
}

export const RATE_LIMIT = 20;
export const RATE_WINDOW_MS = 60_000;

/** 時刻 `t` は `nowMs - windowMs < t <= nowMs` のとき窓内。拒否したリクエストは記録しない。 */
export function checkRate(
  state: RateLimitState,
  nowMs: number,
  limit: number = RATE_LIMIT,
  windowMs: number = RATE_WINDOW_MS,
): { allowed: boolean; next: RateLimitState } {
  const recent: number[] = state.timestamps.filter((t) => t > nowMs - windowMs);
  if (recent.length >= limit) {
    return { allowed: false, next: { timestamps: recent } };
  }
  return { allowed: true, next: { timestamps: [...recent, nowMs] } };
}

export interface LoginAttemptState {
  failures: number[];
  lockedUntil?: number;
}

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_FAILURE_WINDOW_MS = 10 * 60_000;
export const LOGIN_LOCK_MS = 15 * 60_000;

/**
 * パスワード手順の試行を記録する。`rejected` は、ロック中のため試行を評価せず拒否したことを表す。
 * 5 回目の失敗は評価済みの失敗なので `rejected: false` で、次の試行からロックされる。
 * ロック中の試行はロックを延長しない。ロックは `lockedUntil` ちょうどで解ける。
 */
export function recordLoginAttempt(
  state: LoginAttemptState,
  nowMs: number,
  success: boolean,
): { state: LoginAttemptState; rejected: boolean } {
  if (state.lockedUntil !== undefined && nowMs < state.lockedUntil) {
    return { state, rejected: true };
  }
  if (success) {
    return { state: { failures: [] }, rejected: false };
  }
  const failures: number[] = [
    ...state.failures.filter((t) => t > nowMs - LOGIN_FAILURE_WINDOW_MS),
    nowMs,
  ];
  if (failures.length >= LOGIN_MAX_FAILURES) {
    return { state: { failures: [], lockedUntil: nowMs + LOGIN_LOCK_MS }, rejected: false };
  }
  return { state: { failures }, rejected: false };
}
