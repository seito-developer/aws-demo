import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { validateMessage, accumulateChunks } from "../src/validateMessage";

describe("validateMessage", () => {
  // Feature: ai-chatbot, Property 1: メッセージ検証
  it("Property 1: rejects blank, rejects >4000 with length, accepts otherwise", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 4100 }), (s) => {
        const r = validateMessage(s);
        const len = Array.from(s).length;
        if (s.trim().length === 0) expect(r).toEqual({ ok: false, reason: "empty" });
        else if (len > 4000) expect(r).toEqual({ ok: false, reason: "too_long", length: len, max: 4000 });
        else expect(r).toEqual({ ok: true });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: ai-chatbot, Property 1: メッセージ検証
  it("Property 1: whitespace-only strings are empty", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(" ", "\t", "\n", "\u3000"), { maxLength: 50 }), (a) => {
        expect(validateMessage(a.join(""))).toEqual({ ok: false, reason: "empty" });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ai-chatbot, Property 1: メッセージ検証
  it("Property 1: over-long strings report the real length", () => {
    fc.assert(
      fc.property(fc.integer({ min: 4001, max: 6000 }), (n) => {
        expect(validateMessage("a".repeat(n))).toEqual({ ok: false, reason: "too_long", length: n, max: 4000 });
      }),
      { numRuns: 100 },
    );
  });

  it("boundary: 4000 ok, 4001 too_long", () => {
    expect(validateMessage("a".repeat(4000))).toEqual({ ok: true });
    expect(validateMessage("a".repeat(4001))).toEqual({ ok: false, reason: "too_long", length: 4001, max: 4000 });
  });
});

describe("accumulateChunks", () => {
  // Feature: ai-chatbot, Property 2: ストリーミング断片の連結
  it("Property 2: first k chunks concatenate in order; all chunks for full receipt", () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.string(), { maxLength: 30 })
          .chain((chunks) => fc.tuple(fc.constant(chunks), fc.integer({ min: 0, max: chunks.length }))),
        ([chunks, k]) => {
          let expected = "";
          for (let i = 0; i < k; i++) expected += chunks[i];
          expect(accumulateChunks(chunks.slice(0, k))).toBe(expected);
          expect(accumulateChunks(chunks)).toBe(chunks.join(""));
        },
      ),
      { numRuns: 200 },
    );
  });
});
