import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { ApiError, UnauthorizedError, createApiClient } from "../../lib/apiClient";
import { SseParser, newClientMessageId, streamMessage } from "../../lib/streamClient";

const enc = new TextEncoder();
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** A fetch that answers with the given body pieces as a stream. */
function streamFetch(pieces: string[], init: ResponseInit = { status: 200 }, endWith?: Error): typeof fetch {
  return vi.fn(async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const p of pieces) c.enqueue(enc.encode(p));
        if (endWith) setTimeout(() => c.error(endWith), 5); // after the chunks were read
        else c.close();
      },
    });
    return new Response(body, init);
  }) as unknown as typeof fetch;
}

const base = { conversationId: "c1", content: "hi", messageId: "m1" };

describe("SseParser", () => {
  // Helper property (not a numbered spec property): parsing does not depend on how the bytes are split.
  it("yields the same events however the text is split", () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 12 }), { minLength: 1, maxLength: 6 }), fc.integer({ min: 1, max: 7 }), (texts, step) => {
        const whole = texts.map((t) => sse("delta", { text: t })).join("");
        const p = new SseParser();
        const got = [];
        for (let i = 0; i < whole.length; i += step) got.push(...p.push(whole.slice(i, i + step)));
        expect(got.map((e) => (e.data as { text: string }).text)).toEqual(texts);
      }),
      { numRuns: 100 },
    );
  });
});

describe("streamMessage", () => {
  it("joins deltas and reports done", async () => {
    const seen: string[] = [];
    const f = streamFetch([sse("delta", { text: "こん" }), sse("delta", { text: "にちは" }), sse("done", { messageId: "m1", saved: true })]);
    const r = await streamMessage({ ...base, fetch: f, onDelta: (_x, acc) => seen.push(acc) });
    expect(r).toEqual({ kind: "done", text: "こんにちは", messageId: "m1" });
    expect(seen).toEqual(["こん", "こんにちは"]);
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/conversations/c1/messages");
    expect(JSON.parse(init.body as string)).toEqual({ content: "hi", messageId: "m1" });
  });

  it("deadline error keeps the received text", async () => {
    const f = streamFetch([sse("delta", { text: "途中" }), sse("error", { code: "deadline", retryable: true })]);
    expect(await streamMessage({ ...base, fetch: f })).toEqual({ kind: "error", code: "deadline", retryable: true, text: "途中" });
  });

  it("refused is not retryable", async () => {
    const f = streamFetch([sse("error", { code: "refused", retryable: false })]);
    expect(await streamMessage({ ...base, fetch: f })).toMatchObject({ kind: "error", code: "refused", retryable: false });
  });

  it("a stream that ends without done is a disconnect that keeps the text", async () => {
    const f = streamFetch([sse("delta", { text: "ab" })]);
    expect(await streamMessage({ ...base, fetch: f })).toEqual({ kind: "disconnected", text: "ab" });
  });

  it("a broken connection keeps the text", async () => {
    const f = streamFetch([sse("delta", { text: "ab" })], { status: 200 }, new Error("reset"));
    expect(await streamMessage({ ...base, fetch: f })).toEqual({ kind: "disconnected", text: "ab" });
  });

  it("401 calls onUnauthorized and reports unauthorized", async () => {
    const onUnauthorized = vi.fn();
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })) as unknown as typeof fetch;
    expect(await streamMessage({ ...base, fetch: f, onUnauthorized })).toEqual({ kind: "unauthorized" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("HTTP errors carry the error code", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 })) as unknown as typeof fetch;
    expect(await streamMessage({ ...base, fetch: f })).toEqual({ kind: "error", code: "rate_limited", retryable: true, text: "" });
  });

  it("abort keeps the text received so far", async () => {
    const ac = new AbortController();
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(sse("delta", { text: "ab" })));
          init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        },
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    const r = streamMessage({ ...base, fetch: f, signal: ac.signal, onDelta: () => ac.abort() });
    expect(await r).toEqual({ kind: "aborted", text: "ab" });
  });

  it("makes a new client message id each time", () => {
    const ids = new Set(Array.from({ length: 50 }, newClientMessageId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
  });
});

describe("apiClient", () => {
  it("401 calls onUnauthorized and throws UnauthorizedError", async () => {
    const onUnauthorized = vi.fn();
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "second_step_required" }), { status: 401 })) as unknown as typeof fetch;
    const api = createApiClient({ fetch: f, onUnauthorized });
    await expect(api.listConversations()).rejects.toBeInstanceOf(UnauthorizedError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("maps responses and errors", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (url === "/api/conversations") return new Response(JSON.stringify({ conversations: [{ id: "a", title: "t", createdAt: "x", updatedAt: "y" }] }), { status: 200 });
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    }) as unknown as typeof fetch;
    const api = createApiClient({ fetch: f, onUnauthorized: vi.fn() });
    expect((await api.listConversations())[0]?.id).toBe("a");
    await expect(api.deleteConversation("a")).resolves.toBeUndefined();
    await expect(api.getConversation("zz")).rejects.toMatchObject({ status: 404, code: "not_found" });
    await expect(api.getConversation("zz")).rejects.toBeInstanceOf(ApiError);
  });
});
