import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { serializeConversation, parseConversation } from "../src/conversationJson";
import type { Conversation } from "../src/types";

const iso = fc
  .date({ min: new Date("2000-01-01"), max: new Date("2100-01-01"), noInvalidDate: true })
  .map((d) => d.toISOString());
const msgArb = fc.record({
  id: fc.string(),
  role: fc.constantFrom<"user" | "assistant">("user", "assistant"),
  content: fc.string({ unit: "binary" }),
  createdAt: iso,
});
const convArb: fc.Arbitrary<Conversation> = fc.record({
  id: fc.string(),
  ownerId: fc.string(),
  title: fc.string(),
  createdAt: iso,
  updatedAt: iso,
  messages: fc.array(msgArb, { maxLength: 8 }),
});

describe("conversation JSON", () => {
  // Feature: ai-chatbot, Property 8: シリアライズのラウンドトリップ
  it("Property 8: parse(serialize(c)) equals c, input unchanged", () => {
    fc.assert(
      fc.property(convArb, (c) => {
        const copy = structuredClone(c);
        const r = parseConversation(serializeConversation(c));
        expect(c).toEqual(copy);
        expect(r).toEqual({ ok: true, value: c });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: ai-chatbot, Property 9: 不正な JSON の拒否
  it("Property 9: arbitrary text fails without throwing and gives a string path", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const r = parseConversation(s);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(typeof r.error.path).toBe("string");
      }),
      { numRuns: 200 },
    );
  });

  // Feature: ai-chatbot, Property 9: 不正な JSON の拒否
  it("Property 9: schema violations report the offending path", () => {
    fc.assert(
      fc.property(
        convArb.filter((c) => c.messages.length > 0),
        fc.constantFrom("missingTitle", "badRole", "badType", "missingMsgContent", "badVersion"),
        fc.nat(),
        (c, kind, n) => {
          const obj = JSON.parse(serializeConversation(c)) as Record<string, unknown> & {
            messages: Record<string, unknown>[];
          };
          const i = n % c.messages.length;
          let expectedPath: string;
          switch (kind) {
            case "missingTitle":
              delete obj.title;
              expectedPath = "title";
              break;
            case "badRole":
              obj.messages[i].role = "system";
              expectedPath = `messages[${i}].role`;
              break;
            case "badType":
              obj.id = 123;
              expectedPath = "id";
              break;
            case "missingMsgContent":
              delete obj.messages[i].content;
              expectedPath = `messages[${i}].content`;
              break;
            default:
              obj.schemaVersion = 2;
              expectedPath = "schemaVersion";
          }
          const r = parseConversation(JSON.stringify(obj));
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.error.path).toBe(expectedPath);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("non-object JSON fails at root", () => {
    for (const s of ["null", "[]", "42", '"x"', "{"]) {
      const r = parseConversation(s);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.path).toBe("$");
    }
  });
});
