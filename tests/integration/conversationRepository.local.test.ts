// Task 6.9: the Postgres repository gives the same results as the in-memory one, on a real local stack.
// Run: LOCAL_STACK_URL=http://localhost:3001 LOCAL_MAIL_URL=http://localhost:8026 pnpm vitest run tests/integration
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Conversation } from "@app/core";
import { ConversationLimitError, InMemoryConversationRepository, type ConversationRepository } from "../../lib/conversationRepository";
import { PostgresConversationRepository } from "../../lib/postgresConversationRepository";
import { createServerAdmin } from "../../lib/serverAdmin";
import { createUserDataClient } from "../../lib/userDataClient";
import { createUserSecurityRepository } from "../../lib/userSecurityRepository";
import { BACKEND_URL, PUBLISHABLE_KEY, directSignIn, jwtFor, jwtSub, signUpVerified, uniqueEmail } from "./localStack";

/** Compares what both stores must agree on. Timestamps are set by Postgres, so only their order counts. */
function shape(c: Conversation | null): unknown {
  if (c === null) return null;
  return {
    id: c.id,
    ownerId: c.ownerId,
    title: c.title,
    messages: c.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: Date.parse(m.createdAt) })),
  };
}

async function enrolledUser(): Promise<{ id: string; jwt: string }> {
  const email = uniqueEmail("repo");
  const password = "Passw0rd!repo";
  await signUpVerified(email, password);
  const first = await jwtFor(await directSignIn(email, password));
  if (!first.token) throw new Error(`token ${first.status}`);
  const id = jwtSub(first.token);
  await createUserSecurityRepository(createServerAdmin(BACKEND_URL)).markEnrolled(id);
  return { id, jwt: first.token };
}

describe.skipIf(!BACKEND_URL)("ConversationRepository on the local stack (6.9)", () => {
  let alice: { id: string; jwt: string };
  let bob: { id: string; jwt: string };

  beforeAll(async () => {
    alice = await enrolledUser();
    bob = await enrolledUser();
  }, 60_000);

  it("runs the same operation sequence with the same results", async () => {
    const pg: ConversationRepository = new PostgresConversationRepository(createUserDataClient(BACKEND_URL, PUBLISHABLE_KEY, alice.jwt));
    const mem: ConversationRepository = new InMemoryConversationRepository();
    const t0 = Date.now();
    const at = (s: number): string => new Date(t0 + s * 1000).toISOString();
    const msg = (id: string, role: "user" | "assistant", content: string, s: number) => ({ id, role, content, createdAt: at(s) });
    const a: Conversation = { id: randomUUID(), ownerId: alice.id, title: "A", createdAt: at(0), updatedAt: at(1), messages: [msg("m1", "user", "こんにちは", 1)] };
    const b: Conversation = { id: randomUUID(), ownerId: alice.id, title: "B", createdAt: at(2), updatedAt: at(3), messages: [msg("m2", "user", "hi", 3)] };
    const a2: Conversation = { ...a, updatedAt: at(5), messages: [...a.messages, msg("m3", "assistant", "どうも", 4), msg("m4", "user", "続き", 5)] };

    const steps: [string, (r: ConversationRepository) => Promise<unknown>][] = [
      ["list empty", (r) => r.list(alice.id)],
      ["put a", (r) => r.put(a)],
      ["put b", (r) => r.put(b)],
      ["list a,b", async (r) => (await r.list(alice.id)).map((c) => c.id)],
      ["get a", async (r) => shape(await r.get(alice.id, a.id))],
      ["put a2 (resend m1 + 2 new)", (r) => r.put(a2)],
      ["put a2 again (no duplicates)", (r) => r.put(a2)],
      ["get a2", async (r) => shape(await r.get(alice.id, a.id))],
      ["list order after a2", async (r) => (await r.list(alice.id)).map((c) => c.id)],
      ["get other owner", async (r) => shape(await r.get(bob.id, a.id))],
      ["get missing", async (r) => shape(await r.get(alice.id, randomUUID()))],
      ["delete other owner", (r) => r.delete(bob.id, b.id)],
      ["delete b", (r) => r.delete(alice.id, b.id)],
      ["delete b again", (r) => r.delete(alice.id, b.id)],
      ["list after delete", async (r) => (await r.list(alice.id)).map((c) => c.id)],
    ];
    for (const [label, step] of steps) {
      const fromMem = await step(mem);
      const fromPg = await step(pg);
      expect({ label, value: fromPg }).toEqual({ label, value: fromMem });
    }

    const tooMany: Conversation = { ...a, messages: Array.from({ length: 201 }, (_, i) => msg(`x${i}`, "user", "x", 10)) };
    await expect(pg.put(tooMany)).rejects.toBeInstanceOf(ConversationLimitError);
    await expect(mem.put(tooMany)).rejects.toBeInstanceOf(ConversationLimitError);
  }, 60_000);

  it("RLS hides one user's conversations from another, and the Data API refuses writes into them", async () => {
    const pgAlice = new PostgresConversationRepository(createUserDataClient(BACKEND_URL, PUBLISHABLE_KEY, alice.jwt));
    const pgBob = new PostgresConversationRepository(createUserDataClient(BACKEND_URL, PUBLISHABLE_KEY, bob.jwt));
    const c: Conversation = { id: randomUUID(), ownerId: alice.id, title: "secret", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
    await pgAlice.put(c);
    // Bob asks with Alice's owner id: the owner filter is not what protects the row, RLS is.
    expect(await pgBob.get(alice.id, c.id)).toBeNull();
    expect(await pgBob.list(alice.id)).toEqual([]);
    expect(await pgBob.delete(alice.id, c.id)).toBe(false);
    await expect(pgBob.put({ ...c, ownerId: bob.id, title: "taken" })).rejects.toThrow(/conversation put failed/);
    expect((await pgAlice.get(alice.id, c.id))?.title).toBe("secret");
  }, 60_000);
});
