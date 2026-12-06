import type { ContextMessage } from "@app/core";
import { LlmRefusedError, LlmUpstreamError, type LlmClient } from "./llmClient";

export type FakeLlmScript = {
  /** Fragments to yield, in order. */
  chunks: string[];
  /** After the chunks: throw this instead of finishing. */
  then?: { refuse: "content_filter" | "refusal" } | { upstreamStatus: number };
  /** Wait this long (ms) before each fragment. Aborting during the wait rejects. */
  delayMs?: number;
};

export type FakeLlmClient = LlmClient & { readonly calls: { messages: ContextMessage[] }[] };

export function createFakeLlmClient(script: FakeLlmScript): FakeLlmClient {
  const calls: { messages: ContextMessage[] }[] = [];
  return {
    calls,
    async *streamCompletion(messages, signal) {
      calls.push({ messages });
      for (const chunk of script.chunks) {
        if (script.delayMs) await sleep(script.delayMs, signal);
        if (signal.aborted) throw abortError();
        yield chunk;
      }
      if (script.then && "refuse" in script.then) throw new LlmRefusedError(script.then.refuse);
      if (script.then && "upstreamStatus" in script.then) throw new LlmUpstreamError(script.then.upstreamStatus);
    },
  };
}

function abortError(): Error {
  return new DOMException("aborted", "AbortError");
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
