import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { sealTicket, openTicket, type TicketPayload } from "../src/ticket";

const bytes = (n: number) => fc.uint8Array({ minLength: n, maxLength: n });
const val = fc.stringMatching(/^[A-Za-z0-9]{16,32}$/).map((s) => `VAL${s}`);
const cookie = fc.record({ name: fc.constantFrom("a", "b", "c"), value: val });
const payload: fc.Arbitrary<TicketPayload> = fc.oneof(
  fc.record({ emailHash: fc.stringMatching(/^[0-9a-f]{8,64}$/), kind: fc.constant("second_step" as const), twoFactorCookies: fc.array(cookie, { minLength: 1, maxLength: 3 }) }),
  fc.record({ emailHash: fc.stringMatching(/^[0-9a-f]{8,64}$/), kind: fc.constant("enrollment" as const), pendingSession: cookie }),
);
const sampleKey = new Uint8Array(32).fill(7);
const iv = new Uint8Array(12).fill(1);

describe("ticket", () => {
  // Feature: ai-chatbot, Property 20: ticket の封入と開封
  it("Property 20", () => {
    fc.assert(
      fc.property(payload, bytes(32), bytes(32), bytes(12), fc.integer({ min: 0, max: 1e12 }), fc.integer({ min: 1, max: 1e7 }), fc.nat(), (p, key, other, ivb, now, ttl, pos) => {
        const t = sealTicket(p, key, now, ttl, () => ivb);
        // ラウンドトリップ
        const ok = openTicket(t, key, now + ttl);
        if (!(ok.ok && JSON.stringify(ok.payload) === JSON.stringify(p))) return false;
        // 期限切れ
        const ex = openTicket(t, key, now + ttl + 1);
        if (!(ex.ok === false && ex.reason === "expired")) return false;
        // 改変（1 バイト）
        const raw = Buffer.from(t, "base64url");
        raw[pos % raw.length] ^= 0x01;
        const bad = openTicket(raw.toString("base64url"), key, now);
        if (!(bad.ok === false && bad.reason === "invalid")) return false;
        // 異なる鍵
        if (Buffer.compare(Buffer.from(key), Buffer.from(other)) !== 0) {
          const wk = openTicket(t, other, now);
          if (!(wk.ok === false && wk.reason === "invalid")) return false;
        }
        // 平文が現れない
        const values = [p.pendingSession?.value, ...(p.twoFactorCookies ?? []).map((c) => c.value)].filter((v): v is string => v !== undefined);
        const decoded = Buffer.from(t, "base64url").toString("latin1");
        return values.every((v) => !t.includes(v) && !decoded.includes(v));
      }),
      { numRuns: 150 },
    );
  });
  it("rejects garbage and bad key length", () => {
    expect(openTicket("", sampleKey, 0)).toEqual({ ok: false, reason: "invalid" });
    expect(openTicket("%%%", sampleKey, 0)).toEqual({ ok: false, reason: "invalid" });
    const t = sealTicket({ emailHash: "h", kind: "second_step", twoFactorCookies: [] }, sampleKey, 0, 10, () => iv);
    expect(openTicket(t, new Uint8Array(16), 0)).toEqual({ ok: false, reason: "invalid" });
    expect(() => sealTicket({ emailHash: "h", kind: "second_step" }, new Uint8Array(16), 0, 1, () => iv)).toThrow();
  });
});
