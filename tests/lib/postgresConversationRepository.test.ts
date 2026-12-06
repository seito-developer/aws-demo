import { describe, expect, it } from "vitest";
import type { Conversation } from "@app/core";
import { ConversationLimitError } from "../../lib/conversationRepository";
import { PostgresConversationRepository } from "../../lib/postgresConversationRepository";
import type { UserDataClient } from "../../lib/userDataClient";

type Call = { table: string; ops: [string, unknown[]][] };

/** チェーン可能で await できる偽の Data API。table ごとの結果を返す。 */
function fakeClient(results: Record<string, { data: unknown; error: unknown }>) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const result = results[table] ?? { data: null, error: null };
      const builder: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve(result).then(res, rej),
      };
      for (const op of [
        "select",
        "eq",
        "order",
        "upsert",
        "delete",
        "maybeSingle",
      ]) {
        builder[op] = (...args: unknown[]) => {
          call.ops.push([op, args]);
          return builder;
        };
      }
      return builder;
    },
  };
  return { client: client as unknown as UserDataClient, calls };
}

const T = "2026-01-01T00:00:00.000Z";
const conv = (n: number): Conversation => ({
  id: "c1",
  ownerId: "u1",
  title: "t",
  createdAt: T,
  updatedAt: T,
  messages: Array.from({ length: n }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: "x",
    createdAt: T,
  })),
});

describe("PostgresConversationRepository", () => {
  it("put saves user+assistant messages in one array upsert that ignores duplicates", async () => {
    const { client, calls } = fakeClient({});
    await new PostgresConversationRepository(client).put(conv(2));
    const msgCalls = calls.filter((c) => c.table === "messages");
    expect(msgCalls).toHaveLength(1);
    const [op, args] = msgCalls[0].ops[0];
    expect(op).toBe("upsert");
    expect(args[0]).toHaveLength(2);
    expect((args[0] as { client_message_id: string }[]).map((r) => r.client_message_id)).toEqual([
      "m0",
      "m1",
    ]);
    expect(args[1]).toEqual({
      onConflict: "conversation_id,client_message_id",
      ignoreDuplicates: true,
    });
    const convArgs = calls.find((c) => c.table === "conversations")?.ops[0][1][0];
    expect(convArgs).not.toHaveProperty("owner_id");
  });

  it("put checks the 200 limit before any call", async () => {
    const { client, calls } = fakeClient({});
    await expect(new PostgresConversationRepository(client).put(conv(201))).rejects.toBeInstanceOf(
      ConversationLimitError,
    );
    expect(calls).toHaveLength(0);
  });

  it("put throws when the Data API returns an error", async () => {
    const { client } = fakeClient({ messages: { data: null, error: { message: "denied" } } });
    await expect(new PostgresConversationRepository(client).put(conv(1))).rejects.toThrow("denied");
  });

  it("get filters by id and owner, and maps client_message_id to id", async () => {
    const { client, calls } = fakeClient({
      conversations: {
        data: { id: "c1", owner_id: "u1", title: "t", created_at: T, updated_at: T },
        error: null,
      },
      messages: {
        data: [{ client_message_id: "m0", role: "user", content: "hi", created_at: T }],
        error: null,
      },
    });
    const got = await new PostgresConversationRepository(client).get("u1", "c1");
    expect(got?.messages).toEqual([{ id: "m0", role: "user", content: "hi", createdAt: T }]);
    const eqs = calls[0].ops.filter(([o]) => o === "eq").map(([, a]) => a);
    expect(eqs).toEqual([
      ["id", "c1"],
      ["owner_id", "u1"],
    ]);
  });

  it("get returns null when RLS hides the row", async () => {
    const { client } = fakeClient({ conversations: { data: null, error: null } });
    expect(await new PostgresConversationRepository(client).get("u1", "c1")).toBeNull();
  });

  it("delete returns whether a row was deleted", async () => {
    const hit = fakeClient({ conversations: { data: [{ id: "c1" }], error: null } });
    expect(await new PostgresConversationRepository(hit.client).delete("u1", "c1")).toBe(true);
    const miss = fakeClient({ conversations: { data: [], error: null } });
    expect(await new PostgresConversationRepository(miss.client).delete("u2", "c1")).toBe(false);
  });

  it("list returns summaries ordered by updated_at desc", async () => {
    const { client, calls } = fakeClient({
      conversations: {
        data: [{ id: "c1", owner_id: "u1", title: "t", created_at: T, updated_at: T }],
        error: null,
      },
    });
    const got = await new PostgresConversationRepository(client).list("u1");
    expect(got).toHaveLength(1);
    expect(got[0].messages).toEqual([]);
    expect(calls[0].ops.find(([o]) => o === "order")?.[1]).toEqual([
      "updated_at",
      { ascending: false },
    ]);
  });
});
