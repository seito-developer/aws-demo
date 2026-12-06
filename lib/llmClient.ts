// Server-side only. OpenAI Chat Completions with stream:true, via fetch (no SDK).
import type { ContextMessage } from "@app/core";

export interface LlmClient {
  /** Yields text fragments. Throws LlmRefusedError / LlmUpstreamError; an aborted signal rejects with the fetch AbortError. */
  streamCompletion(messages: ContextMessage[], signal: AbortSignal): AsyncIterable<string>;
}

/** The model refused, or the content filter stopped it. The caller maps this to the `refused` SSE error. */
export class LlmRefusedError extends Error {
  readonly kind = "refused" as const;
  constructor(readonly reason: "content_filter" | "refusal") {
    super(`LLM refused: ${reason}`);
    this.name = "LlmRefusedError";
  }
}

/** OpenAI answered with a non-2xx status or a broken stream. 429 maps to `rate_limited`, the rest to `upstream_error`. */
export class LlmUpstreamError extends Error {
  readonly kind = "upstream" as const;
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`LLM upstream error: status ${status}${code ? ` (${code})` : ""}`);
    this.name = "LlmUpstreamError";
  }
  get rateLimited(): boolean {
    return this.status === 429;
  }
}

export type OpenAiLlmClientOptions = {
  apiKey: string;
  model: string;
  /** Sent as max_completion_tokens so a reply fits the 55 s deadline. */
  maxCompletionTokens?: number;
  baseUrl?: string;
  fetch?: typeof fetch;
};

type Chunk = { choices?: { delta?: { content?: string | null; refusal?: string | null }; finish_reason?: string | null }[] };

export function createOpenAiLlmClient(options: OpenAiLlmClientOptions): LlmClient {
  const baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;

  return {
    async *streamCompletion(messages, signal) {
      const res = await doFetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
        body: JSON.stringify({
          model: options.model,
          messages,
          stream: true,
          max_completion_tokens: options.maxCompletionTokens ?? 2048,
        }),
      });
      if (!res.ok) {
        let code: string | undefined;
        try {
          const body = (await res.json()) as { error?: { code?: string | null; type?: string } };
          code = body.error?.code ?? body.error?.type ?? undefined;
        } catch {
          // Body is not JSON; the status is enough.
        }
        throw new LlmUpstreamError(res.status, code);
      }
      if (!res.body) throw new LlmUpstreamError(res.status, "no_body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, nl).replace(/\r$/, "");
            buffer = buffer.slice(nl + 1);
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") return;
            let chunk: Chunk;
            try {
              chunk = JSON.parse(data) as Chunk;
            } catch {
              throw new LlmUpstreamError(res.status, "bad_chunk");
            }
            for (const choice of chunk.choices ?? []) {
              if (choice.delta?.refusal) throw new LlmRefusedError("refusal");
              if (choice.delta?.content) yield choice.delta.content;
              if (choice.finish_reason === "content_filter") throw new LlmRefusedError("content_filter");
            }
          }
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    },
  };
}
