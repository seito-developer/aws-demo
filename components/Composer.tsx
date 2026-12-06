"use client";
// Message input (Requirements 1.4, 1.5, 1.6, 2.4, 7.2-7.4).
import type { KeyboardEvent } from "react";
import { decideEnterKey } from "../packages/core/src/enterKey";
import { MAX_MESSAGE_LENGTH, type MessageValidation } from "../packages/core/src/validateMessage";

export function validationMessage(v: MessageValidation): string | null {
  if (v.ok) return null;
  if (v.reason === "empty") return "本文を入力してください。";
  return `文字数の上限（${MAX_MESSAGE_LENGTH.toLocaleString("en-US")} 文字）を超えています。現在 ${v.length.toLocaleString("en-US")} 文字です。`;
}

export type ComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  sending: boolean;
  /** Validation message from the last send attempt. */
  error: string | null;
};

export function Composer({ value, onChange, onSend, onStop, sending, error }: ComposerProps) {
  const count = Array.from(value).length;
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    const action = decideEnterKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing });
    if (action === "send") {
      e.preventDefault(); // Shift+Enter ("newline") keeps the browser default: a line break.
      if (!sending) onSend();
    }
  }
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        if (!sending) onSend();
      }}
    >
      <textarea
        className="composer__input"
        value={value}
        rows={3}
        aria-label="メッセージ"
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="composer__bar">
        <span className={count > MAX_MESSAGE_LENGTH ? "composer__count composer__count--over" : "composer__count"}>
          {`${count.toLocaleString("en-US")} / ${MAX_MESSAGE_LENGTH.toLocaleString("en-US")}`}
        </span>
        {sending ? (
          <button type="button" className="btn" onClick={onStop}>
            生成を止める
          </button>
        ) : null}
        <button type="submit" className="btn btn--primary" disabled={sending}>
          {sending ? "送信中…" : "送信"}
        </button>
      </div>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
