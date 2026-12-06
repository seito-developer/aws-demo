// Server-side only. Handlers for /api/conversations/** (tasks 7.2, 7.4).
// Route files in app/api/conversations/** only wrap these in Next's GET/POST/DELETE exports.
import {
  buildContext,
  validateMessage,
  RATE_WINDOW_MS,
  type Conversation,
  type Message,
} from "@app/core";
import { loadConfig } from "./config";
import { ConversationLimitError, MAX_MESSAGES_PER_CONVERSATION, type ConversationRepository } from "./conversationRepository";
import { LlmRefusedError, LlmUpstreamError, createOpenAiLlmClient, type LlmClient } from "./llmClient";
import { PostgresConversationRepository } from "./postgresConversationRepository";
import { createRateLimitRepository, type RateLimitRepository } from "./rateLimitRepository";
import { json, protectedRoute, type AuthedUser, type ProtectedContext, type ProtectedDeps, type RouteCtx } from "./protectedRoute";
import { createServerAdmin } from "./serverAdmin";
import { createUserDataClient } from "./userDataClient";

/** Time to the first fragment (Requirement 5.1) and to the end of the whole stream (Requirement 2.6). */
export const FIRST_CHUNK_TIMEOUT_MS = 30_000;
export const STREAM_DEADLINE_MS = 55_000;
// shortcut: the budget counts code points, not model tokens (safe for Japanese, ~1 token per character); use a tokenizer if cost matters.
export const MAX_INPUT_TOKENS = 12_000;
const TITLE_LENGTH = 40;

export type SseErrorCode = "timeout" | "rate_limited" | "upstream_error" | "refused" | "save_failed" | "deadline";

export type ChatApiDeps = {
  auth?: ProtectedDeps;
  /** Repository that reads and writes with the user's JWT (RLS). */
  repositoryFor: (user: AuthedUser) => ConversationRepository;
  /** Rate limit store (service_role). */
  rateLimit: RateLimitRepository;
  llm: LlmClient;
  systemPrompt: string;
  nowMs: () => number;
  newId: () => string;
};

export function defaultChatApiDeps(): ChatApiDeps {
  const config = loadConfig();
  return {
    repositoryFor: (user) =>
      new PostgresConversationRepository(createUserDataClient(config.backendUrl, config.backendPublishableKey, user.jwt)),
    rateLimit: createRateLimitRepository(createServerAdmin(config.backendUrl)),
    llm: createOpenAiLlmClient({ apiKey: config.openaiApiKey, model: config.openaiModel }),
    systemPrompt: config.systemPrompt,
    nowMs: () => Date.now(),
    newId: () => crypto.randomUUID(),
  };
}

// Deps are built on the first request, not at import time (tests and `next build` have no env).
function lazy(deps: ChatApiDeps | undefined): () => ChatApiDeps {
  let d = deps;
  return () => (d ??= defaultChatApiDeps());
}

function notFound(): Response {
  return json({ error: "not_found" }, 404);
}

type Handler = (request: Request, routeCtx?: RouteCtx) => Promise<Response>;

function wrap(deps: ChatApiDeps | undefined, run: (ctx: ProtectedContext, d: ChatApiDeps) => Promise<Response>): Handler {
  const get = lazy(deps);
  return (request, routeCtx) => protectedRoute((ctx) => run(ctx, get()), deps?.auth)(request, routeCtx);
}

function summary(c: Conversation) {
  return { id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

export function listConversationsHandler(deps?: ChatApiDeps): Handler {
  return wrap(deps, async ({ user }, d) => {
    const list = await d.repositoryFor(user).list(user.id);
    return json({ conversations: list.map(summary) }, 200);
  });
}

export function createConversationHandler(deps?: ChatApiDeps): Handler {
  return wrap(deps, async ({ user }, d) => {
    const now = new Date(d.nowMs()).toISOString();
    const conversation: Conversation = { id: d.newId(), ownerId: user.id, title: "", createdAt: now, updatedAt: now, messages: [] };
    await d.repositoryFor(user).put(conversation);
    return json({ conversation }, 201);
  });
}

export function getConversationHandler(deps?: ChatApiDeps): Handler {
  return wrap(deps, async ({ user, params }, d) => {
    const c = await d.repositoryFor(user).get(user.id, params.id ?? "");
    return c ? json({ conversation: c }, 200) : notFound();
  });
}

export function deleteConversationHandler(deps?: ChatApiDeps): Handler {
  return wrap(deps, async ({ user, params }, d) => {
    const ok = await d.repositoryFor(user).delete(user.id, params.id ?? "");
    return ok ? new Response(null, { status: 204 }) : notFound();
  });
}

// ---- POST /api/conversations/{id}/messages (SSE) ----

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

async function readBody(request: Request): Promise<{ content: string; messageId?: string } | null> {
  try {
    const body: unknown = await request.json();
    if (body === null || typeof body !== "object") return null;
    const { content, messageId } = body as Record<string, unknown>;
    if (typeof content !== "string") return null;
    if (messageId !== undefined && (typeof messageId !== "string" || !MESSAGE_ID_PATTERN.test(messageId))) return null;
    return { content, messageId };
  } catch {
    return null;
  }
}

/** Body: `{ content: string, messageId?: string }` (messageId = the client's id; makes a resend idempotent). */
export function sendMessageHandler(deps?: ChatApiDeps): Handler {
  return wrap(deps, async ({ request, user, params, logError }, d) => {
    const startedAt = d.nowMs();
    const body = await readBody(request);
    if (!body) return json({ error: "bad_request" }, 400);
    const check = validateMessage(body.content);
    if (!check.ok) return json({ error: check.reason }, 400);

    // Rate limit first (service_role); a denied request is not recorded.
    const { allowed } = await d.rateLimit.consume(user.id, startedAt);
    if (!allowed) {
      return json({ error: "rate_limited" }, 429, { "retry-after": String(Math.ceil(RATE_WINDOW_MS / 1000)) });
    }

    const repo = d.repositoryFor(user);
    const conversation = await repo.get(user.id, params.id ?? "");
    if (!conversation) return notFound();

    const userMessage: Message = {
      id: body.messageId ?? d.newId(),
      role: "user",
      content: body.content,
      createdAt: new Date(startedAt).toISOString(),
    };
    // A resend carries the same id: do not keep the earlier copy.
    const history = conversation.messages.filter((m) => m.id !== userMessage.id);
    if (history.length + 2 > MAX_MESSAGES_PER_CONVERSATION) return json({ error: "conversation_full" }, 409);

    const context = buildContext(d.systemPrompt, [...history, userMessage], MAX_INPUT_TOKENS, (t) => Array.from(t).length);

    const firstChunk = new AbortController();
    const deadline = new AbortController();
    const cancelled = new AbortController();
    const signal = AbortSignal.any([firstChunk.signal, deadline.signal, request.signal, cancelled.signal]);
    const firstTimer = setTimeout(() => firstChunk.abort(), FIRST_CHUNK_TIMEOUT_MS);
    // The deadline counts from the start of the request, not from the LLM call.
    const deadlineTimer = setTimeout(() => deadline.abort(), Math.max(0, STREAM_DEADLINE_MS - (d.nowMs() - startedAt)));

    const encoder = new TextEncoder();
    let clientGone = false;

    const save = async (assistantText: string): Promise<boolean> => {
      const messages: Message[] = [...history, userMessage];
      if (assistantText.length > 0) {
        messages.push({ id: d.newId(), role: "assistant", content: assistantText, createdAt: new Date(d.nowMs()).toISOString() });
      }
      const now = new Date(d.nowMs()).toISOString();
      const title = conversation.title !== "" ? conversation.title : Array.from(history.find((m) => m.role === "user")?.content ?? userMessage.content).slice(0, TITLE_LENGTH).join("");
      try {
        await repo.put({ ...conversation, title, updatedAt: now, messages });
        return true;
      } catch (e) {
        logError(e instanceof ConversationLimitError ? "ConversationLimitError" : "SaveFailed");
        return false;
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown): void => {
          if (clientGone) return;
          try {
            controller.enqueue(encoder.encode(sse(event, data)));
          } catch {
            clientGone = true;
          }
        };
        const fail = (code: SseErrorCode): void => send("error", { code, retryable: code !== "refused" });

        let received = "";
        try {
          for await (const chunk of d.llm.streamCompletion(context, signal)) {
            if (received === "") clearTimeout(firstTimer);
            received += chunk;
            send("delta", { text: chunk });
          }
          clearTimeout(firstTimer);
          if (signal.aborted) throw new DOMException("aborted", "AbortError");
          const ok = await save(received);
          if (ok) send("done", { messageId: userMessage.id, saved: true });
          else fail("save_failed");
        } catch (e) {
          if (deadline.signal.aborted) {
            // Keep what was received (Requirement 2.6), then report the deadline.
            const ok = await save(received);
            fail(ok ? "deadline" : "save_failed");
          } else if (firstChunk.signal.aborted) {
            fail("timeout");
          } else if (request.signal.aborted || cancelled.signal.aborted) {
            clientGone = true;
            if (received.length > 0) await save(received);
          } else if (e instanceof LlmRefusedError) {
            fail("refused");
          } else if (e instanceof LlmUpstreamError) {
            fail(e.rateLimited ? "rate_limited" : "upstream_error");
          } else {
            logError(e instanceof Error ? e.name : "UnknownError");
            fail("upstream_error");
          }
        } finally {
          clearTimeout(firstTimer);
          clearTimeout(deadlineTimer);
          try {
            controller.close();
          } catch {
            // already closed by the client
          }
        }
      },
      cancel() {
        clientGone = true;
        cancelled.abort();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
    });
  });
}
