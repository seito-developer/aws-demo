import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createConversationHandler, deleteConversationHandler, getConversationHandler, listConversationsHandler, sendMessageHandler } from "../../lib/chatApi";
import { createFakeLlmClient } from "../../lib/fakeLlmClient";
import { makeDeps, req } from "./helpers";

const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("conversation routes", () => {
  it("creates, lists, gets and deletes a conversation", async () => {
    const { deps } = makeDeps({ llm: createFakeLlmClient({ chunks: [] }) });
    const created = await createConversationHandler(deps)(req("/api/conversations", { method: "POST", as: "alice" }));
    expect(created.status).toBe(201);
    const { conversation } = await created.json();
    expect(conversation.ownerId).toBe("alice");

    const list = await (await listConversationsHandler(deps)(req("/api/conversations", { as: "alice" }))).json();
    expect(list.conversations.map((c: { id: string }) => c.id)).toEqual([conversation.id]);

    const got = await getConversationHandler(deps)(req("/x", { as: "alice" }), idCtx(conversation.id));
    expect(got.status).toBe(200);
    const del = await deleteConversationHandler(deps)(req("/x", { method: "DELETE", as: "alice" }), idCtx(conversation.id));
    expect(del.status).toBe(204);
    expect((await getConversationHandler(deps)(req("/x", { as: "alice" }), idCtx(conversation.id))).status).toBe(404);
  });

  it("returns 401 without a session and second_step_required when not enrolled", async () => {
    const { deps } = makeDeps({ llm: createFakeLlmClient({ chunks: [] }) }, { carol: { enrolled: false } });
    expect((await listConversationsHandler(deps)(req("/x"))).status).toBe(401);
    const res = await listConversationsHandler(deps)(req("/x", { as: "carol" }));
    expect(await res.json()).toEqual({ error: "second_step_required" });
  });

  // Feature: ai-chatbot, Property 10: 他ユーザーの会話へのアクセス拒否
  it("Property 10: another user's conversation is denied exactly like a missing one", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 200 }), fc.string({ minLength: 1, maxLength: 100 }), async (secret, attack) => {
        const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: ["x"] }) });
        const now = new Date().toISOString();
        await repo.put({
          id: "conv-a", ownerId: "alice", title: "t", createdAt: now, updatedAt: now,
          messages: [{ id: "m1", role: "user", content: `S:${secret}`, createdAt: now }],
        });
        const before = JSON.stringify(await repo.get("alice", "conv-a"));

        const send = (id: string) =>
          sendMessageHandler(deps)(
            req("/x", { method: "POST", as: "bob", body: JSON.stringify({ content: attack.trim() === "" ? "a" : attack }) }),
            idCtx(id),
          );
        const responses = [
          [await getConversationHandler(deps)(req("/x", { as: "bob" }), idCtx("conv-a")), await getConversationHandler(deps)(req("/x", { as: "bob" }), idCtx("nope"))],
          [await deleteConversationHandler(deps)(req("/x", { method: "DELETE", as: "bob" }), idCtx("conv-a")), await deleteConversationHandler(deps)(req("/x", { method: "DELETE", as: "bob" }), idCtx("nope"))],
          [await send("conv-a"), await send("nope")],
        ];
        for (const [other, missing] of responses) {
          expect(other.status).toBe(404);
          const a = await other.text();
          expect(a).toBe(await missing.text());
          expect(a).not.toContain(secret.length > 3 ? secret : "\u0000");
        }
        expect(JSON.stringify(await repo.get("alice", "conv-a"))).toBe(before);
        expect(await repo.list("bob")).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
