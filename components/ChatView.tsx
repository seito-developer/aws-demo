"use client";
// Chat_Page body (task 10.5). State lives in lib/chatState.ts; the network in lib/apiClient.ts and lib/streamClient.ts.
import { useRouter } from "next/navigation";
import { useEffect, useReducer, useRef, useState } from "react";
import { sortMessagesForDisplay } from "../packages/core/src/sortConversations";
import { validateMessage } from "../packages/core/src/validateMessage";
import { ApiError, UnauthorizedError, apiClient } from "../lib/apiClient";
import { chatReducer, initialChatState, type ChatState, type PendingSend } from "../lib/chatState";
import { newClientMessageId, streamMessage, type StreamOutcome } from "../lib/streamClient";
import { AiDisclaimer } from "./AiDisclaimer";
import { Composer, validationMessage } from "./Composer";
import { MessageList } from "./MessageList";

export function ChatNotice({ state, onResend }: { state: ChatState; onResend: () => void }) {
  if (!state.notice) return null;
  return (
    <div className="notice" role="alert">
      <span>{state.notice.text}</span>
      {state.notice.canResend && state.failed ? (
        <button type="button" className="btn btn--small" onClick={onResend}>
          再送信
        </button>
      ) : null}
    </div>
  );
}

function outcomeFromError(e: unknown): StreamOutcome {
  if (e instanceof UnauthorizedError) return { kind: "unauthorized" };
  if (e instanceof ApiError) return { kind: "error", code: e.code, retryable: e.status >= 500 || e.status === 429, text: "" };
  return { kind: "disconnected", text: "" };
}

export function ChatView({ conversationId }: { conversationId?: string }) {
  const router = useRouter();
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [draft, setDraft] = useState("");
  const [validation, setValidation] = useState<string | null>(null);
  const [loading, setLoading] = useState(conversationId !== undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const idRef = useRef<string | null>(conversationId ?? null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!conversationId) return;
    let cancelled = false;
    apiClient
      .getConversation(conversationId)
      .then((c) => {
        if (cancelled) return;
        dispatch({ type: "loaded", messages: sortMessagesForDisplay(c.messages) });
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (cancelled || e instanceof UnauthorizedError) return; // 401: the browser is already on its way to /login
        setLoadError(e instanceof ApiError && e.status === 404 ? "会話が見つかりません。" : "会話を読み込めませんでした。");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  // Leaving the page: stop the stream; the server saves what it already has.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function run(send: PendingSend): Promise<void> {
    dispatch({ type: "send_started", send, now: new Date().toISOString() });
    let id = idRef.current;
    if (!id) {
      try {
        id = (await apiClient.createConversation()).id;
        idRef.current = id;
      } catch (e) {
        dispatch({ type: "finished", send, outcome: outcomeFromError(e) });
        return;
      }
    }
    const ac = new AbortController();
    abortRef.current = ac;
    const outcome = await streamMessage({
      conversationId: id,
      content: send.content,
      messageId: send.messageId,
      signal: ac.signal,
      onDelta: (_fragment, accumulated) => dispatch({ type: "delta", messageId: send.messageId, accumulated }),
    });
    abortRef.current = null;
    dispatch({ type: "finished", send, outcome });
    // A new conversation gets its own URL once the answer is saved.
    if (!conversationId && outcome.kind === "done") router.replace(`/chat/${id}`);
  }

  function onSend(): void {
    if (state.sending) return;
    const v = validateMessage(draft);
    const msg = validationMessage(v);
    setValidation(msg);
    if (msg) return; // Requirements 1.4, 1.5: nothing is sent
    const content = draft;
    setDraft("");
    void run({ content, messageId: newClientMessageId() });
  }

  function onNewConversation(): void {
    abortRef.current?.abort();
    if (conversationId) {
      router.push("/chat");
      return;
    }
    idRef.current = null;
    dispatch({ type: "reset" });
    setDraft("");
    setValidation(null);
  }

  return (
    <section className="chat">
      <div className="chat__head">
        <h1 className="page-title">チャット</h1>
        <button type="button" className="btn btn--small" onClick={onNewConversation}>
          新しい会話
        </button>
      </div>
      <AiDisclaimer />
      {loadError ? (
        <p className="error" role="alert">
          {loadError}
        </p>
      ) : loading ? (
        <p className="muted" role="status">
          読み込み中…
        </p>
      ) : (
        <MessageList messages={state.messages} sending={state.sending} />
      )}
      <ChatNotice state={state} onResend={() => state.failed && void run(state.failed)} />
      <Composer
        value={draft}
        onChange={setDraft}
        onSend={onSend}
        onStop={() => abortRef.current?.abort()}
        sending={state.sending}
        error={validation}
      />
    </section>
  );
}
