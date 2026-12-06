import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { checkRate, recordLoginAttempt, type RateLimitState, type LoginAttemptState } from "../src/rateLimit";

const MIN = 60_000;

function run(gaps: number[]): { t: number; allowed: boolean }[] {
  let state: RateLimitState = { timestamps: [] };
  let t = 1_000_000;
  return gaps.map((gap) => {
    t += gap;
    const r = checkRate(state, t);
    state = r.next;
    return { t, allowed: r.allowed };
  });
}

describe("checkRate", () => {
  // Feature: ai-chatbot, Property 13: レート制限
  it("Property 13: <=20 accepted per 60s window; reject only with 20 accepted in prior 60s; states independent", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 5000 }), { maxLength: 120 }),
        fc.array(fc.integer({ min: 0, max: 5000 }), { maxLength: 40 }),
        (gaps, otherGaps) => {
          const res = run(gaps);
          const accepted = res.filter((x) => x.allowed).map((x) => x.t);
          for (const a of accepted) {
            expect(accepted.filter((t) => t >= a && t < a + MIN).length).toBeLessThanOrEqual(20);
          }
          for (const x of res.filter((r) => !r.allowed)) {
            expect(accepted.filter((t) => t > x.t - MIN && t <= x.t).length).toBe(20);
          }
          // Another user's state is separate: running it alone gives the same answer
          // as running it after the first user's requests.
          const alone = run(otherGaps);
          run(gaps);
          expect(run(otherGaps)).toEqual(alone);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("21st request in 60s is rejected, then accepted after the window", () => {
    let s: RateLimitState = { timestamps: [] };
    for (let i = 0; i < 20; i++) s = checkRate(s, 1000 + i).next;
    expect(checkRate(s, 1020).allowed).toBe(false);
    expect(checkRate(s, 1000 + MIN).allowed).toBe(true);
  });
});

describe("recordLoginAttempt", () => {
  const fail = (s: LoginAttemptState, t: number): { state: LoginAttemptState; rejected: boolean } =>
    recordLoginAttempt(s, t, false);

  // Feature: ai-chatbot, Property 17: ログイン失敗によるロックアウト
  it("Property 17: 5 failures in 10 min lock for 15 min (even a correct password); then success is accepted", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 2.4 * MIN }), { minLength: 4, maxLength: 4 }),
        fc.integer({ min: 0, max: 15 * MIN - 1 }),
        fc.boolean(),
        fc.integer({ min: 0, max: 100 * MIN }),
        (gaps, during, successDuring, after) => {
          let t = 5_000_000;
          const first = fail({ failures: [] }, t);
          expect(first.rejected).toBe(false);
          let state = first.state;
          for (const g of gaps) {
            t += g;
            const r = fail(state, t);
            expect(r.rejected).toBe(false);
            state = r.state;
          }
          const d = recordLoginAttempt(state, t + during, successDuring);
          expect(d.rejected).toBe(true);
          const ok = recordLoginAttempt(d.state, t + 15 * MIN + after, true);
          expect(ok.rejected).toBe(false);
          expect(ok.state.failures).toEqual([]);
          expect(ok.state.lockedUntil).toBeUndefined();
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: ai-chatbot, Property 17: ログイン失敗によるロックアウト
  it("Property 17: 4 or fewer failures, or a success between failures, never lock", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 5 * MIN }), { minLength: 3, maxLength: 3 }),
        fc.integer({ min: 0, max: 3 }),
        (gaps, successAt) => {
          let s: LoginAttemptState = { failures: [] };
          let t = 1_000;
          s = fail(s, t).state;
          for (const g of gaps) {
            t += g;
            const r = fail(s, t);
            expect(r.rejected).toBe(false);
            s = r.state;
          }
          expect(s.lockedUntil).toBeUndefined();
          expect(recordLoginAttempt(s, t + 1, true).rejected).toBe(false);

          // 8 attempts with successes inserted: never 5 failures in a row
          let s2: LoginAttemptState = { failures: [] };
          let t2 = 1_000;
          for (let i = 0; i < 8; i++) {
            t2 += 1000;
            const success = i === successAt + 1 || i === successAt + 5;
            const r = recordLoginAttempt(s2, t2, success);
            expect(r.rejected).toBe(false);
            s2 = r.state;
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("failures older than 10 minutes do not count", () => {
    let s: LoginAttemptState = { failures: [] };
    for (let i = 0; i < 4; i++) s = fail(s, i * 1000).state;
    const r = fail(s, 11 * MIN);
    expect(r.state.lockedUntil).toBeUndefined();
    expect(r.state.failures).toHaveLength(1);
  });
});
