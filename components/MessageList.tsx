"use client";
// Message display (Requirements 1.2, 1.3, 4.3, 6.4, 7.5, 7.6).
// Text goes through the framework's normal escaping only; raw HTML is never inserted (Requirement 6.4).
import { useEffect, useRef } from "react";
import type { MessageDto } from "../lib/apiClient";
import { CopyButton } from "./CopyButton";

export const WAITING_TEXT = "応答を待っています…";

export function MessageList({ messages, sending }: { messages: MessageDto[]; sending: boolean }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const last = messages[messages.length - 1];
  // Scroll to the newest message when one is added or the last one grows (Requirement 7.5).
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length, last?.content]);

  return (
    <div className="message-list" role="log" aria-live="polite" aria-label="会話">
      {messages.length === 0 ? <p className="muted">メッセージを入力して会話を始めましょう。</p> : null}
      {messages.map((m) => {
        const waiting = sending && m.role === "assistant" && m.content === "" && m === last;
        return (
          <article key={m.id} className={`message message--${m.role}`}>
            <div className="message__role">{m.role === "user" ? "あなた" : "AI"}</div>
            <div className="message__body">{waiting ? <span role="status">{WAITING_TEXT}</span> : m.content}</div>
            {m.role === "assistant" && m.content !== "" ? <CopyButton text={m.content} /> : null}
          </article>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
