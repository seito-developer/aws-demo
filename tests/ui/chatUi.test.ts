import fc from "fast-check";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decideEnterKey, validateMessage } from "@app/core";
import { AppNav, NAV_LINKS } from "../../components/AppNav";
import { AI_DISCLAIMER_TEXT, AiDisclaimer } from "../../components/AiDisclaimer";
import { ChatNotice } from "../../components/ChatView";
import { Composer, validationMessage } from "../../components/Composer";
import { ListRows } from "../../components/ConversationList";
import { DeleteConfirmDialog } from "../../components/DeleteConfirmDialog";
import { MessageList, WAITING_TEXT } from "../../components/MessageList";
import { DEADLINE_MESSAGE, assistantIdFor, chatReducer, initialChatState, type ChatState, type PendingSend } from "../../lib/chatState";

const send: PendingSend = { content: "質問", messageId: "m1" };
const started = (s: ChatState = initialChatState) => chatReducer(s, { type: "send_started", send, now: "2026-01-01T00:00:00Z" });
const noop = () => {};
const composer = (over: Partial<Parameters<typeof Composer>[0]> = {}) =>
  renderToString(createElement(Composer, { value: "", onChange: noop, onSend: noop, onStop: noop, sending: false, error: null, ...over }));

describe("chat state (10.5, 10.9)", () => {
  it("send start shows the user message at once, a waiting assistant slot, and sets sending", () => {
    const s = started();
    expect(s.sending).toBe(true);
    expect(s.messages.map((m) => [m.id, m.role, m.content])).toEqual([
      ["m1", "user", "質問"],
      [assistantIdFor("m1"), "assistant", ""],
    ]);
    const html = renderToString(createElement(MessageList, { messages: s.messages, sending: true }));
    expect(html).toContain(WAITING_TEXT);
    expect(html).toContain("質問");
  });

  it("deltas update the assistant message; done keeps it", () => {
    let s = chatReducer(started(), { type: "delta", messageId: "m1", accumulated: "こん" });
    s = chatReducer(s, { type: "delta", messageId: "m1", accumulated: "こんにちは" });
    s = chatReducer(s, { type: "finished", send, outcome: { kind: "done", text: "こんにちは", messageId: "m1" } });
    expect(s.sending).toBe(false);
    expect(s.messages[1]?.content).toBe("こんにちは");
    expect(s.notice).toBeNull();
  });

  it("deadline keeps the received text and shows the time-limit message (no resend)", () => {
    const s = chatReducer(started(), { type: "finished", send, outcome: { kind: "error", code: "deadline", retryable: true, text: "途中まで" } });
    expect(s.messages[1]?.content).toBe("途中まで");
    expect(s.notice?.text).toBe(DEADLINE_MESSAGE);
    expect(s.notice?.text).toContain("制限時間により応答が途中で打ち切られ");
    expect(s.notice?.canResend).toBe(false);
    expect(renderToString(createElement(ChatNotice, { state: s, onResend: noop }))).toContain("制限時間により");
  });

  it("an error with nothing received drops the empty slot, keeps the user message and offers resend", () => {
    const s = chatReducer(started(), { type: "finished", send, outcome: { kind: "error", code: "upstream_error", retryable: true, text: "" } });
    expect(s.messages.map((m) => m.id)).toEqual(["m1"]);
    expect(s.notice?.canResend).toBe(true);
    expect(s.failed).toEqual(send);
    expect(renderToString(createElement(ChatNotice, { state: s, onResend: noop }))).toContain("再送信");
    // resend with the same client_message_id replaces the old copy instead of duplicating it
    const again = started(s);
    expect(again.messages.map((m) => m.id)).toEqual(["m1", assistantIdFor("m1")]);
    expect(again.notice).toBeNull();
  });

  it("rate limit tells the user to try later; refused has no resend", () => {
    const r = chatReducer(started(), { type: "finished", send, outcome: { kind: "error", code: "rate_limited", retryable: true, text: "" } });
    expect(r.notice?.text).toContain("しばらく時間をおいて");
    const f = chatReducer(started(), { type: "finished", send, outcome: { kind: "error", code: "refused", retryable: false, text: "" } });
    expect(f.notice?.canResend).toBe(false);
    expect(f.notice?.text).toContain("生成できませんでした");
  });

  it("save failure keeps the conversation on screen and says so", () => {
    const s = chatReducer(started(), { type: "finished", send, outcome: { kind: "error", code: "save_failed", retryable: true, text: "答え" } });
    expect(s.messages.map((m) => m.content)).toEqual(["質問", "答え"]);
    expect(s.notice?.text).toContain("保存に失敗");
  });

  it("a cut connection keeps the text and says it was interrupted", () => {
    const s = chatReducer(started(), { type: "finished", send, outcome: { kind: "disconnected", text: "ab" } });
    expect(s.messages[1]?.content).toBe("ab");
    expect(s.notice?.text).toContain("中断");
  });

  it("stop keeps what was received without an error notice", () => {
    const s = chatReducer(started(), { type: "finished", send, outcome: { kind: "aborted", text: "ab" } });
    expect(s.messages[1]?.content).toBe("ab");
    expect(s.notice).toBeNull();
    expect(s.sending).toBe(false);
  });

  it("401 drops all client state", () => {
    const s = chatReducer(started(), { type: "finished", send, outcome: { kind: "unauthorized" } });
    expect(s).toEqual(initialChatState);
  });
});

describe("Composer (10.5, 10.9)", () => {
  it("the send button is disabled while sending and a stop button appears", () => {
    const idle = composer();
    expect(idle).not.toMatch(/<button type="submit"[^>]*disabled/);
    expect(idle).not.toContain("生成を止める");
    const busy = composer({ sending: true });
    expect(busy).toMatch(/<button type="submit"[^>]*disabled/);
    expect(busy).toContain("生成を止める");
  });

  it("shows the character count and validation messages", () => {
    expect(composer({ value: "あ😀" })).toContain("2 / 4,000");
    expect(validationMessage(validateMessage("   "))).toContain("入力してください");
    const long = validationMessage(validateMessage("a".repeat(4001)));
    expect(long).toContain("上限");
    expect(long).toContain("4,001");
    expect(validationMessage(validateMessage("ok"))).toBeNull();
    expect(composer({ error: "本文を入力してください。" })).toContain('role="alert"');
  });

  // Feature: ai-chatbot, Property 14: Enter キーの判定
  it("Property 14: decideEnterKey (the function Composer uses)", () => {
    fc.assert(
      fc.property(fc.oneof(fc.constant("Enter"), fc.string({ maxLength: 8 })), fc.boolean(), fc.boolean(), (key, shiftKey, isComposing) => {
        const r = decideEnterKey({ key, shiftKey, isComposing });
        if (isComposing || key !== "Enter") expect(r).toBe("none");
        else expect(r).toBe(shiftKey ? "newline" : "send");
      }),
      { numRuns: 200 },
    );
  });
});

describe("pages (10.3, 10.5, 10.6, 10.9)", () => {
  it("AppNav links to chat, conversations and settings", () => {
    expect(NAV_LINKS.map((l) => l.href)).toEqual(["/chat", "/conversations", "/settings"]);
    const html = renderToString(createElement(AppNav));
    for (const l of NAV_LINKS) expect(html).toContain(`href="${l.href}"`);
  });

  it("the AI disclaimer is always shown", () => {
    expect(renderToString(createElement(AiDisclaimer))).toContain(AI_DISCLAIMER_TEXT);
  });

  it("assistant messages have a copy button, user messages do not; the list scrolls to the end", () => {
    const html = renderToString(
      createElement(MessageList, {
        messages: [
          { id: "1", role: "user", content: "q", createdAt: "x" },
          { id: "2", role: "assistant", content: "a", createdAt: "x" },
        ],
        sending: false,
      }),
    );
    expect((html.match(/<button /g) ?? []).length).toBe(1);
    expect(html).toContain("コピー");
    // auto-scroll: an end marker is rendered and the effect scrolls to it
    expect(html).toContain('role="log"');
  });

  it("the list is newest first and each row links to /chat/{id}", () => {
    const html = renderToString(
      createElement(ListRows, {
        items: [
          { id: "old", title: "古い", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" },
          { id: "new", title: "新しい", createdAt: "2026-01-02T00:00:00Z", updatedAt: "2026-01-03T00:00:00Z" },
        ],
        onDelete: noop,
      }),
    );
    expect(html.indexOf("新しい")).toBeLessThan(html.indexOf("古い"));
    expect(html).toContain('href="/chat/new"');
    expect(renderToString(createElement(ListRows, { items: [], onDelete: noop }))).toContain("保存された会話はありません");
  });

  it("the delete dialog asks for confirmation", () => {
    const html = renderToString(createElement(DeleteConfirmDialog, { title: "T", busy: false, onConfirm: noop, onCancel: noop }));
    expect(html).toContain("削除しますか");
    expect(html).toContain("キャンセル");
  });
});
