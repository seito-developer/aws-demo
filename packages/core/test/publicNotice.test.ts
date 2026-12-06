import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { publicNotice, type PublicNoticeKind } from "../src/publicNotice";

const kinds: PublicNoticeKind[] = ["sign_up", "verification_email_resend", "second_step_resend"];

describe("publicNotice", () => {
  // Feature: ai-chatbot, Property 22: 登録の有無を明かさない応答
  it("Property 22", () => {
    fc.assert(
      fc.property(fc.constantFrom(...kinds), (kind) => {
        const a = publicNotice(kind, true);
        const b = publicNotice(kind, false);
        return a.status === 200 && JSON.stringify(a) === JSON.stringify(b);
      }),
      { numRuns: 100 },
    );
  });
  it("sign_up message only says the email was sent", () => {
    const m = publicNotice("sign_up", true).message;
    expect(m).toContain("確認メールを送信");
    expect(m).not.toMatch(/登録済み|使用できません|すでに|既に/);
  });
});
