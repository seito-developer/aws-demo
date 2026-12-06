import { describe, it } from "vitest";
import fc from "fast-check";
import { decideEnterKey } from "../src/enterKey";

describe("decideEnterKey", () => {
  // Feature: ai-chatbot, Property 14: Enter キーの判定
  it("Property 14", () => {
    fc.assert(
      fc.property(fc.oneof(fc.constant("Enter"), fc.string(), fc.constantFrom("a", "Tab", "enter", "Escape")), fc.boolean(), fc.boolean(), (key, shiftKey, isComposing) => {
        const r = decideEnterKey({ key, shiftKey, isComposing });
        if (isComposing || key !== "Enter") return r === "none";
        return r === (shiftKey ? "newline" : "send");
      }),
      { numRuns: 200 },
    );
  });
});
