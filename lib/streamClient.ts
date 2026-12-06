// Browser-side SSE client for POST /api/conversations/{id}/messages (task 10.2).
// Client-safe: single core files are imported by relative path (the "@app/core" index pulls node:crypto).
import { accumulateChunks } from "../packages/core/src/validateMessage";
import { readErrorCode, redirectToLogin } from "./apiClient";

export type SseEvent = { event: string; data: unknown };

/** Incremental SSE parser: feed text pieces, get complete events. Handles events split across pieces and CRLF. */
export class SseParser {
  private buffer = "";

  push(piece: string): SseEvent[] {
    this.buffer += piece.replace(/\r\n/g, "\n");
    const out: SseEvent[] = [];
    let idx: number;
    while ((idx = this.buffer.indexOf("\n\n")) >= 0) {
      const block = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 2);
      const ev = parseBlock(block);
      if (ev) out.push(ev);
    }
    return out;
  }
}

function parseBlock(block: string): SseEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) continue;
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (data.length === 0) return null;
  try {
    return { event, data: JSON.parse(data.join("\n")) };
  } catch {
    return null;
  }
}

export type StreamOutcome =
  | { kind: "done"; text: string; messageId: string }
  | { kind: "aborted"; text: string }
  /** The connection ended or broke without a `done` or `error` event (Requirement 5.5). */
  | { kind: "disconnected"; text: string }
  /** `code`: SSE error code (timeout, upstream_error, rate_limited, refused, deadline, save_failed) or an HTTP error code (empty, too_long, not_found, conversation_full, rate_limited, ...). */
  | { kind: "error"; code: string; retryable: boolean; text: string }
  | { kind: "unauthorized" };

export type SendOptions = {
  conversationId: string;
  content: string;
  /** `client_message_id`: new for each user send, reused when the same message is resent. */
  messageId: string;
  signal?: AbortSignal;
  /** Called with the new fragment and the text received so far. */
  onDelta?: (fragment: string, accumulated: string) => void;
  fetch?: typeof fetch;
  onUnauthorized?: () => void;
};

export function newClientMessageId(): string {
  return globalThis.crypto.randomUUID();
}

export async function streamMessage(opts: SendOptions): Promise<StreamOutcome> {
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const chunks: string[] = [];
  const text = () => accumulateChunks(chunks);
  const unauthorized = (): StreamOutcome => {
    (opts.onUnauthorized ?? redirectToLogin)();
    return { kind: "unauthorized" };
  };

  let res: Response;
  try {
    res = await doFetch(`/api/conversations/${encodeURIComponent(opts.conversationId)}/messages`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ content: opts.content, messageId: opts.messageId }),
      signal: opts.signal,
    });
  } catch {
    return opts.signal?.aborted ? { kind: "aborted", text: "" } : { kind: "disconnected", text: "" };
  }

  if (res.status === 401) return unauthorized();
  if (!res.ok || !res.body) {
    const code = await readErrorCode(res);
    return { kind: "error", code, retryable: res.status === 429 || res.status >= 500, text: "" };
  }

  const parser = new SseParser();
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const ev of parser.push(decoder.decode(value, { stream: true }))) {
        const d = (ev.data ?? {}) as Record<string, unknown>;
        if (ev.event === "delta" && typeof d.text === "string") {
          chunks.push(d.text);
          opts.onDelta?.(d.text, text());
        } else if (ev.event === "done") {
          return { kind: "done", text: text(), messageId: typeof d.messageId === "string" ? d.messageId : opts.messageId };
        } else if (ev.event === "error") {
          return {
            kind: "error",
            code: typeof d.code === "string" ? d.code : "upstream_error",
            retryable: d.retryable !== false,
            text: text(),
          };
        }
      }
    }
  } catch {
    return opts.signal?.aborted ? { kind: "aborted", text: text() } : { kind: "disconnected", text: text() };
  }
  return opts.signal?.aborted ? { kind: "aborted", text: text() } : { kind: "disconnected", text: text() };
}
