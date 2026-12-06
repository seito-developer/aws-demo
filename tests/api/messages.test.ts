import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendMessageHandler } from "../../lib/chatApi";
import type { ConversationRepository } from "../../lib/conversationRepository";
import { createFakeLlmClient } from "../../lib/fakeLlmClient";
import { createOpenAiLlmClient } from "../../lib/llmClient";
import { makeDeps, parseSse, req } from "./helpers";

const NOW = new Date("2026-01-01T00:00:00Z").toISOString();
const ctx = { params: Promise.resolve({ id: "c1" }) };
const post = (content: unknown, as = "alice", extra: Record<string, unknown> = {}) =>
  req("/api/conversations/c1/messages", { method: "POST", as, body: JSON.stringify({ content, ...extra }) });

async function seed(repo: ConversationRepository) {
  await repo.put({ id: "c1", ownerId: "alice", title: "", createdAt: NOW, updatedAt: NOW, messages: [] });
}

afterEach(() => vi.useRealTimers());

describe("POST /api/conversations/{id}/messages", () => {
  it("streams delta then done, then the user and assistant messages are saved", async () => {
    const llm = createFakeLlmClient({ chunks: ["こん", "にちは"] });
    const { deps, repo } = makeDeps({ llm });
    await seed(repo);
    const res = await sendMessageHandler(deps)(post("やあ", "alice", { messageId: "cm1" }), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(parseSse(await res.text())).toEqual([
      { event: "delta", data: { text: "こん" } },
      { event: "delta", data: { text: "にちは" } },
      { event: "done", data: { messageId: "cm1", saved: true } },
    ]);
    const saved = await repo.get("alice", "c1");
    expect(saved?.messages.map((m) => [m.id, m.role, m.content])).toEqual([["cm1", "user", "やあ"], ["id-1", "assistant", "こんにちは"]]);
    expect(saved?.title).toBe("やあ");
    expect(llm.calls[0].messages[0]).toEqual({ role: "system", content: "SYS" });
  });

  it.each([
    ["empty", "   "],
    ["too_long", "あ".repeat(4001)],
  ])("returns 400 for %s content", async (reason, content) => {
    const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: ["x"] }) });
    await seed(repo);
    const res = await sendMessageHandler(deps)(post(content), ctx);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: reason });
  });

  it("returns 400 for a body that is not JSON with a string content", async () => {
    const { deps } = makeDeps({ llm: createFakeLlmClient({ chunks: [] }) });
    const res = await sendMessageHandler(deps)(req("/x", { method: "POST", as: "alice", body: "not json" }), ctx);
    expect(res.status).toBe(400);
  });

  it("returns 429 with Retry-After when the rate limit is exceeded, and does not call the LLM", async () => {
    const llm = createFakeLlmClient({ chunks: ["x"] });
    const { deps, repo } = makeDeps({ llm, rateLimit: { consume: async () => ({ allowed: false }) } });
    await seed(repo);
    const res = await sendMessageHandler(deps)(post("hi"), ctx);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(llm.calls).toHaveLength(0);
  });

  it("returns 401 without a session, 401 second_step_required when not enrolled", async () => {
    const { deps } = makeDeps({ llm: createFakeLlmClient({ chunks: [] }) }, { carol: { enrolled: false } });
    expect((await sendMessageHandler(deps)(req("/x", { method: "POST", body: "{}" }), ctx)).status).toBe(401);
    const res = await sendMessageHandler(deps)(post("hi", "carol"), ctx);
    expect(await res.json()).toEqual({ error: "second_step_required" });
  });

  it("returns 500 without a stream when the repository throws unexpectedly", async () => {
    const { deps, logs } = makeDeps({ llm: createFakeLlmClient({ chunks: [] }), rateLimit: { consume: async () => { throw new Error("db down: text=私の質問"); } } });
    const res = await sendMessageHandler(deps)(post("私の質問"), ctx);
    expect(res.status).toBe(500);
    expect(logs.join("")).not.toContain("私の質問");
  });

  it.each([
    ["refused", { refuse: "content_filter" as const }, "refused"],
    ["upstream 500", { upstreamStatus: 500 }, "upstream_error"],
    ["upstream 429", { upstreamStatus: 429 }, "rate_limited"],
  ])("sends error %s and saves nothing", async (_n, then, code) => {
    const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: [], then }) });
    await seed(repo);
    const events = parseSse(await (await sendMessageHandler(deps)(post("hi"), ctx)).text());
    expect(events).toEqual([{ event: "error", data: { code, retryable: code !== "refused" } }]);
    expect((await repo.get("alice", "c1"))?.messages).toEqual([]);
  });

  it("sends save_failed when saving fails, after the deltas", async () => {
    const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: ["a"] }) });
    await seed(repo);
    repo.put = async () => { throw new Error("conversation upsert failed: rls"); };
    const events = parseSse(await (await sendMessageHandler(deps)(post("hi"), ctx)).text());
    expect(events.map((e) => e.event)).toEqual(["delta", "error"]);
    expect(events[1].data.code).toBe("save_failed");
  });

  describe("timers (fake)", () => {
    beforeEach(() => vi.useFakeTimers());

    it("sends timeout after 30 s without a first fragment", async () => {
      const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: ["a"], delayMs: 40_000 }) });
      await seed(repo);
      const res = await sendMessageHandler(deps)(post("hi"), ctx);
      const text = res.text();
      await vi.advanceTimersByTimeAsync(29_999);
      let settled = false;
      void text.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(parseSse(await text)).toEqual([{ event: "error", data: { code: "timeout", retryable: true } }]);
      expect((await repo.get("alice", "c1"))?.messages).toEqual([]);
    });

    it("sends deadline at 55 s and saves what was received", async () => {
      // Fragments every 10 s: five arrive (10..50 s) before the 55 s deadline.
      const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: ["a", "b", "c", "d", "e", "f", "g"], delayMs: 10_000 }) });
      await seed(repo);
      const res = await sendMessageHandler(deps)(post("hi", "alice", { messageId: "cm1" }), ctx);
      const text = res.text();
      await vi.advanceTimersByTimeAsync(55_000);
      const events = parseSse(await text);
      expect(events.map((e) => e.event)).toEqual(["delta", "delta", "delta", "delta", "delta", "error"]);
      expect(events[5].data).toEqual({ code: "deadline", retryable: true });
      const saved = await repo.get("alice", "c1");
      expect(saved?.messages.map((m) => [m.role, m.content])).toEqual([["user", "hi"], ["assistant", "abcde"]]);
    });

    it("a first fragment before 30 s clears the 30 s timer (no timeout later)", async () => {
      const { deps, repo } = makeDeps({ llm: createFakeLlmClient({ chunks: ["a", "b", "c"], delayMs: 20_000 }) });
      await seed(repo);
      const res = await sendMessageHandler(deps)(post("hi"), ctx);
      const text = res.text();
      await vi.advanceTimersByTimeAsync(60_000);
      const events = parseSse(await text);
      // 3 fragments need 60 s > 55 s: ends with deadline, never timeout.
      expect(events.at(-1)?.data.code).toBe("deadline");
      expect(events.some((e) => e.data?.code === "timeout")).toBe(false);
    });
  });

  it("integration: fake OpenAI stream is relayed in order and saved after done", async () => {
    const sseBody = [
      `data: ${JSON.stringify({ choices: [{ delta: { role: "assistant" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Hel" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
    ];
    const seen: { url: string; body: any; auth: string | null }[] = [];
    const fakeFetch: typeof fetch = async (url, init) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get("authorization") });
      const enc = new TextEncoder();
      return new Response(new ReadableStream({ start(c) { for (const p of sseBody) c.enqueue(enc.encode(p)); c.close(); } }), { status: 200 });
    };
    const llm = createOpenAiLlmClient({ apiKey: "k", model: "m", fetch: fakeFetch });
    const { deps, repo } = makeDeps({ llm });
    await seed(repo);
    const order: string[] = [];
    const put = repo.put.bind(repo);
    repo.put = async (c) => (order.push("saved"), put(c));

    const res = await sendMessageHandler(deps)(post("Hi", "alice", { messageId: "cm1" }), ctx);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = dec.decode(value);
      text += chunk;
      for (const e of parseSse(chunk)) order.push(e.event);
    }
    expect(order).toEqual(["delta", "delta", "saved", "done"]);
    expect(parseSse(text).at(-1)).toEqual({ event: "done", data: { messageId: "cm1", saved: true } });
    expect(seen[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(seen[0].body.stream).toBe(true);
    expect(seen[0].body.messages).toEqual([{ role: "system", content: "SYS" }, { role: "user", content: "Hi" }]);
    expect((await repo.get("alice", "c1"))?.messages.map((m) => m.content)).toEqual(["Hi", "Hello"]);
  });
});
