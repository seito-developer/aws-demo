import { describe, expect, it } from "vitest";
import { createFakeLlmClient } from "../../lib/fakeLlmClient";
import { createOpenAiLlmClient, LlmRefusedError, LlmUpstreamError } from "../../lib/llmClient";

function sse(...events: (object | string)[]): Response {
  const body = events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}
const delta = (content: string) => ({ choices: [{ delta: { content }, finish_reason: null }] });

async function collect(it: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const s of it) out.push(s);
  return out;
}

function client(fetchImpl: typeof fetch) {
  return createOpenAiLlmClient({ apiKey: "sk-test", model: "gpt-6-luna", fetch: fetchImpl });
}
const messages = [
  { role: "system" as const, content: "sys" },
  { role: "user" as const, content: "hi" },
];

describe("OpenAI LlmClient", () => {
  it("sends a streaming Chat Completions request and yields fragments", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const c = client(async (url, init) => {
      seen = { url: String(url), init: init! };
      return sse(delta("こん"), delta("にちは"), { choices: [{ delta: {}, finish_reason: "stop" }] }, "[DONE]");
    });
    expect(await collect(c.streamCompletion(messages, new AbortController().signal))).toEqual(["こん", "にちは"]);
    expect(seen!.url).toBe("https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(String(seen!.init.body));
    expect(body).toMatchObject({ model: "gpt-6-luna", stream: true, messages });
    expect(body.max_completion_tokens).toBeGreaterThan(0);
    expect((seen!.init.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
  });

  it("handles a multi-byte character split across reads", async () => {
    const bytes = new TextEncoder().encode(`data: ${JSON.stringify(delta("あ"))}\n\ndata: [DONE]\n\n`);
    const cut = bytes.indexOf(0xe3) + 1;
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(bytes.slice(0, cut));
        ctrl.enqueue(bytes.slice(cut));
        ctrl.close();
      },
    });
    const c = client(async () => new Response(stream, { status: 200 }));
    expect(await collect(c.streamCompletion(messages, new AbortController().signal))).toEqual(["あ"]);
  });

  it("raises LlmRefusedError on finish_reason content_filter, after earlier text", async () => {
    const c = client(async () => sse(delta("a"), { choices: [{ delta: {}, finish_reason: "content_filter" }] }));
    const got: string[] = [];
    await expect(
      (async () => {
        for await (const s of c.streamCompletion(messages, new AbortController().signal)) got.push(s);
      })(),
    ).rejects.toMatchObject({ kind: "refused", reason: "content_filter" });
    expect(got).toEqual(["a"]);
  });

  it("raises LlmRefusedError on a refusal delta", async () => {
    const c = client(async () => sse({ choices: [{ delta: { refusal: "I can't help with that." }, finish_reason: null }] }));
    await expect(collect(c.streamCompletion(messages, new AbortController().signal))).rejects.toBeInstanceOf(LlmRefusedError);
  });

  it("maps HTTP errors to LlmUpstreamError (429 is rateLimited)", async () => {
    const c429 = client(async () => new Response(JSON.stringify({ error: { code: "rate_limit_exceeded" } }), { status: 429 }));
    const err = await collect(c429.streamCompletion(messages, new AbortController().signal)).catch((e) => e);
    expect(err).toBeInstanceOf(LlmUpstreamError);
    expect(err).toMatchObject({ status: 429, code: "rate_limit_exceeded", rateLimited: true });
    const c500 = client(async () => new Response("oops", { status: 500 }));
    const err2 = await collect(c500.streamCompletion(messages, new AbortController().signal)).catch((e) => e);
    expect(err2).toMatchObject({ status: 500, rateLimited: false });
  });

  it("passes the AbortSignal to fetch and rejects when aborted", async () => {
    const ac = new AbortController();
    const c = client((_url, init) => new Promise((_res, rej) => init!.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))));
    const p = collect(c.streamCompletion(messages, ac.signal));
    ac.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("fake LlmClient", () => {
  it("yields scripted chunks and records calls", async () => {
    const fake = createFakeLlmClient({ chunks: ["a", "b"] });
    expect(await collect(fake.streamCompletion(messages, new AbortController().signal))).toEqual(["a", "b"]);
    expect(fake.calls[0].messages).toEqual(messages);
  });
  it("can end in a refusal or an upstream error", async () => {
    const r = createFakeLlmClient({ chunks: ["a"], then: { refuse: "content_filter" } });
    await expect(collect(r.streamCompletion(messages, new AbortController().signal))).rejects.toBeInstanceOf(LlmRefusedError);
    const u = createFakeLlmClient({ chunks: [], then: { upstreamStatus: 503 } });
    await expect(collect(u.streamCompletion(messages, new AbortController().signal))).rejects.toBeInstanceOf(LlmUpstreamError);
  });
  it("stops when aborted", async () => {
    const fake = createFakeLlmClient({ chunks: ["a", "b"], delayMs: 50 });
    const ac = new AbortController();
    const p = collect(fake.streamCompletion(messages, ac.signal));
    setTimeout(() => ac.abort(), 10);
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });
});
