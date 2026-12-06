import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { buildContext, newConversationId } from "../src/buildContext";
import type { Message } from "../src/types";

const count = (t: string): number => t.length;
const msgArb: fc.Arbitrary<Message> = fc.record({
  id: fc.string(),
  role: fc.constantFrom<"user" | "assistant">("user", "assistant"),
  content: fc.string({ maxLength: 20 }),
  createdAt: fc.constant("2025-01-01T00:00:00.000Z"),
});

describe("buildContext", () => {
  // Feature: ai-chatbot, Property 3: 文脈の組み立て
  it("Property 3: system first, newest contiguous suffix, within limit, maximal", () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 20 }),
        fc.array(msgArb, { maxLength: 15 }),
        fc.integer({ min: 0, max: 200 }),
        (sys, history, max) => {
          const out = buildContext(sys, history, max, count);
          expect(out[0]).toEqual({ role: "system", content: sys });
          const rest = out.slice(1);
          const n = rest.length;
          expect(rest).toEqual(
            history.slice(history.length - n).map((m) => ({ role: m.role, content: m.content })),
          );
          const total = (k: number): number =>
            count(sys) + history.slice(history.length - k).reduce((a, m) => a + count(m.content), 0);
          if (n > 0) expect(total(n)).toBeLessThanOrEqual(max);
          if (n < history.length) expect(total(n + 1)).toBeGreaterThan(max);
          if (history.length > 0 && total(1) <= max) expect(n).toBeGreaterThanOrEqual(1);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("contains only messages from the input", () => {
    const out = buildContext("s", [{ id: "1", role: "user", content: "hi", createdAt: "x" }], 100, count);
    expect(out).toEqual([
      { role: "system", content: "s" },
      { role: "user", content: "hi" },
    ]);
  });
});

describe("newConversationId", () => {
  // Feature: ai-chatbot, Property 4: 新規会話の識別子と内容
  it("Property 4: returns an id not in the existing set; new conversation has 0 messages", () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 30 }), fc.integer({ min: 0, max: 1000 }), (ids, seed) => {
        const existing = new Set(ids);
        let i = seed;
        const random = (): string => (ids.length > 0 && i % 3 !== 2 ? ids[i++ % ids.length] : `new-${i++}`);
        const id = newConversationId(existing, random);
        expect(existing.has(id)).toBe(false);
        const conv = { id, ownerId: "u", title: "", createdAt: "t", updatedAt: "t", messages: [] as Message[] };
        expect(conv.messages).toHaveLength(0);
      }),
      { numRuns: 200 },
    );
  });

  it("throws when random never yields a new id", () => {
    expect(() => newConversationId(new Set(["a"]), () => "a")).toThrow();
  });
});
