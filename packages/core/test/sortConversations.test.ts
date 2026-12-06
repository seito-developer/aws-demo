import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { sortConversationsForList, sortMessagesForDisplay } from "../src/sortConversations";
import type { Conversation, Message } from "../src/types";

const iso = fc
  .date({ min: new Date("2000-01-01"), max: new Date("2100-01-01"), noInvalidDate: true })
  .map((d) => d.toISOString());
const msgArb: fc.Arbitrary<Message> = fc.record({
  id: fc.uuid(),
  role: fc.constantFrom<"user" | "assistant">("user", "assistant"),
  content: fc.string(),
  createdAt: iso,
});

describe("sortMessagesForDisplay", () => {
  // Feature: ai-chatbot, Property 6: Message の表示順
  it("Property 6: ascending by createdAt, same elements, input unchanged", () => {
    fc.assert(
      fc.property(fc.array(msgArb, { maxLength: 30 }), (msgs) => {
        const copy = structuredClone(msgs);
        const out = sortMessagesForDisplay(msgs);
        expect(msgs).toEqual(copy);
        for (let i = 1; i < out.length; i++) {
          expect(Date.parse(out[i - 1].createdAt)).toBeLessThanOrEqual(Date.parse(out[i].createdAt));
        }
        const key = (m: Message): string => m.id;
        expect(out.map(key).sort()).toEqual(msgs.map(key).sort());
      }),
      { numRuns: 200 },
    );
  });
});

describe("sortConversationsForList", () => {
  it("descending by updatedAt", () => {
    const mk = (id: string, updatedAt: string): Conversation => ({
      id,
      ownerId: "u",
      title: id,
      createdAt: updatedAt,
      updatedAt,
      messages: [],
    });
    const out = sortConversationsForList([
      mk("a", "2025-01-01T00:00:00.000Z"),
      mk("c", "2025-03-01T00:00:00.000Z"),
      mk("b", "2025-02-01T00:00:00.000Z"),
    ]);
    expect(out.map((c) => c.id)).toEqual(["c", "b", "a"]);
  });
});
