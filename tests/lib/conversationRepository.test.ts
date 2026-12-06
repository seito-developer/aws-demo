import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Conversation } from "@app/core";
import {
  ConversationLimitError,
  InMemoryConversationRepository,
} from "../../lib/conversationRepository";

const owner = fc.constantFrom("u1", "u2", "u3");
const time = fc
  .integer({ min: 0, max: 4_000_000_000_000 })
  .map((ms) => new Date(ms).toISOString());

const conversations = fc
  .uniqueArray(
    fc.record({
      id: fc.uuid(),
      ownerId: owner,
      title: fc.string({ maxLength: 40 }),
      createdAt: time,
      updatedAt: time,
      messages: fc.constant([] as Conversation["messages"]),
    }),
    { selector: (c) => c.id, maxLength: 15 },
  );

async function seed(list: Conversation[]): Promise<InMemoryConversationRepository> {
  const repo = new InMemoryConversationRepository();
  for (const c of list) await repo.put(c);
  return repo;
}

describe("InMemoryConversationRepository", () => {
  // Feature: ai-chatbot, Property 5: 一覧の所有者分離と並び順
  it("Property 5: list returns only the owner's conversations, newest updatedAt first", async () => {
    await fc.assert(
      fc.asyncProperty(conversations, owner, async (list, u) => {
        const repo = await seed(list);
        const got = await repo.list(u);
        const expectedIds = list.filter((c) => c.ownerId === u).map((c) => c.id);
        expect(got.every((c) => c.ownerId === u)).toBe(true);
        expect(got.map((c) => c.id).sort()).toEqual([...expectedIds].sort());
        for (let i = 1; i < got.length; i++) {
          expect(Date.parse(got[i - 1].updatedAt)).toBeGreaterThanOrEqual(
            Date.parse(got[i].updatedAt),
          );
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: ai-chatbot, Property 7: 会話の削除
  it("Property 7: delete removes only that conversation", async () => {
    await fc.assert(
      fc.asyncProperty(
        conversations.filter((l) => l.length > 0),
        fc.nat(),
        async (list, n) => {
          const repo = await seed(list);
          const target = list[n % list.length];
          const before = await Promise.all(
            list.filter((c) => c.id !== target.id).map((c) => repo.get(c.ownerId, c.id)),
          );
          expect(await repo.delete(target.ownerId, target.id)).toBe(true);
          expect(await repo.get(target.ownerId, target.id)).toBeNull();
          const after = await Promise.all(
            list.filter((c) => c.id !== target.id).map((c) => repo.get(c.ownerId, c.id)),
          );
          expect(after).toEqual(before);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("get and delete with another owner's id change nothing", async () => {
    const repo = new InMemoryConversationRepository();
    const c: Conversation = {
      id: "c1",
      ownerId: "u1",
      title: "t",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      messages: [],
    };
    await repo.put(c);
    expect(await repo.get("u2", "c1")).toBeNull();
    expect(await repo.delete("u2", "c1")).toBe(false);
    expect(await repo.get("u1", "c1")).toEqual(c);
  });

  it("rejects more than 200 messages", async () => {
    const repo = new InMemoryConversationRepository();
    const messages = Array.from({ length: 201 }, (_, i) => ({
      id: `m${i}`,
      role: "user" as const,
      content: "x",
      createdAt: "2026-01-01T00:00:00.000Z",
    }));
    const c: Conversation = {
      id: "c1",
      ownerId: "u1",
      title: "t",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      messages,
    };
    await expect(repo.put(c)).rejects.toBeInstanceOf(ConversationLimitError);
    await repo.put({ ...c, messages: messages.slice(0, 200) });
    expect((await repo.get("u1", "c1"))?.messages).toHaveLength(200);
  });
});
