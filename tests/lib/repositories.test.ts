import { describe, expect, it } from "vitest";
import { LOGIN_LOCK_MS, LOGIN_MAX_FAILURES, RATE_LIMIT, RATE_WINDOW_MS } from "@app/core";
import { createLoginAttemptRepository, hashEmail } from "../../lib/loginAttemptRepository";
import { createRateLimitRepository } from "../../lib/rateLimitRepository";
import { createSecondStepSendRepository } from "../../lib/secondStepSendRepository";
import { createUserSecurityRepository } from "../../lib/userSecurityRepository";
import { createFakeAdminDb } from "./fakeAdminDb";

describe("hashEmail", () => {
  it("is SHA-256 hex of the lowercased address", () => {
    expect(hashEmail("A@Example.COM")).toBe(hashEmail("a@example.com"));
    expect(hashEmail("a@example.com")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEmail("a@example.com")).toBe("08168cd80dfd534ab0f10af10f1303fe00af2d43ab5c1432360d137f8197e17a");
  });
});

describe("RateLimitRepository", () => {
  it("allows up to the limit in a window, then denies without recording", async () => {
    const { db, rows } = createFakeAdminDb();
    const repo = createRateLimitRepository(db);
    for (let i = 0; i < RATE_LIMIT; i++) expect((await repo.consume("u1", 1000 + i)).allowed).toBe(true);
    expect((await repo.consume("u1", 2000)).allowed).toBe(false);
    expect((rows("rate_limits")[0].timestamps as number[]).length).toBe(RATE_LIMIT);
    expect(rows("rate_limits")[0].version).toBe(RATE_LIMIT - 1);
    expect((await repo.consume("u1", 1000 + RATE_WINDOW_MS + RATE_LIMIT)).allowed).toBe(true);
  });

  it("drops old timestamps on the next write to the same key", async () => {
    const { db, rows } = createFakeAdminDb();
    const repo = createRateLimitRepository(db);
    await repo.consume("u1", 1000);
    await repo.consume("u1", 1000 + RATE_WINDOW_MS + 1);
    expect(rows("rate_limits")[0].timestamps).toEqual([1000 + RATE_WINDOW_MS + 1]);
  });

  it("retries after losing a version race", async () => {
    const { db, rows, hooks } = createFakeAdminDb();
    const repo = createRateLimitRepository(db);
    await repo.consume("u1", 1000);
    let raced = false;
    hooks.beforeUpdate = () => {
      if (raced) return;
      raced = true;
      Object.assign(rows("rate_limits")[0], { timestamps: [1000, 1500], version: 5 }); // another writer
    };
    expect((await repo.consume("u1", 2000)).allowed).toBe(true);
    expect(rows("rate_limits")[0].timestamps).toEqual([1000, 1500, 2000]);
    expect(rows("rate_limits")[0].version).toBe(6);
  });

  it("gives up after repeated conflicts", async () => {
    const { db, rows, hooks } = createFakeAdminDb();
    const repo = createRateLimitRepository(db);
    await repo.consume("u1", 1000);
    hooks.beforeUpdate = () => {
      rows("rate_limits")[0].version = (rows("rate_limits")[0].version as number) + 1;
    };
    await expect(repo.consume("u1", 2000)).rejects.toThrow(/conflict/);
  });
});

describe("LoginAttemptRepository", () => {
  it("locks after the max failures and stores only the hash", async () => {
    const { db, rows } = createFakeAdminDb();
    const repo = createLoginAttemptRepository(db);
    const t = 1_000_000;
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) await repo.record("User@Example.com", t + i, false);
    expect(await repo.isLocked("user@example.com", t + 10)).toBe(true);
    expect(await repo.isLocked("user@example.com", t + LOGIN_MAX_FAILURES - 1 + LOGIN_LOCK_MS)).toBe(false);
    expect(rows("login_attempts")[0].email_hash).toBe(hashEmail("user@example.com"));
    expect(JSON.stringify(rows("login_attempts"))).not.toContain("example.com");
    expect((await repo.record("user@example.com", t + 20, false)).rejected).toBe(true);
  });

  it("clears failures on success", async () => {
    const { db, rows } = createFakeAdminDb();
    const repo = createLoginAttemptRepository(db);
    await repo.record("a@b.co", 1000, false);
    await repo.record("a@b.co", 2000, true);
    expect(rows("login_attempts")[0].failures).toEqual([]);
    expect(rows("login_attempts")[0].version).toBe(1);
  });

  it("retries after losing a version race", async () => {
    const { db, rows, hooks } = createFakeAdminDb();
    const repo = createLoginAttemptRepository(db);
    await repo.record("a@b.co", 1000, false);
    let raced = false;
    hooks.beforeUpdate = () => {
      if (raced) return;
      raced = true;
      Object.assign(rows("login_attempts")[0], { failures: [1000, 1100], version: 9 });
    };
    await repo.record("a@b.co", 2000, false);
    expect(rows("login_attempts")[0].failures).toEqual([1000, 1100, 2000]);
  });
});

describe("SecondStepSendRepository", () => {
  it("stores and updates the last send time per address", async () => {
    const { db, rows } = createFakeAdminDb();
    const repo = createSecondStepSendRepository(db);
    expect(await repo.getLastSentAt("a@b.co")).toBeUndefined();
    await repo.markSent("A@B.co", 100);
    await repo.markSent("a@b.co", 200);
    expect(await repo.getLastSentAt("a@b.co")).toBe(200);
    expect(rows("second_step_sends")).toHaveLength(1);
  });
});

describe("UserSecurityRepository", () => {
  it("marks enrolled idempotently", async () => {
    const { db, rows } = createFakeAdminDb();
    const repo = createUserSecurityRepository(db);
    expect(await repo.isEnrolled("u1")).toBe(false);
    await repo.markEnrolled("u1");
    await repo.markEnrolled("u1");
    expect(await repo.isEnrolled("u1")).toBe(true);
    expect(rows("user_security")).toHaveLength(1);
  });
});
