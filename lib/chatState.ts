// Pure state for the Chat_Page (tasks 10.5, 10.9). No React, no I/O: the ChatView component wires it to the StreamClient.
import type { MessageDto } from "./apiClient";
import type { StreamOutcome } from "./streamClient";

export type ChatNotice = {
  code: string;
  text: string;
  /** Show the resend button: the failed message can be sent again with the same client_message_id. */
  canResend: boolean;
};

export type PendingSend = { content: string; messageId: string };

export type ChatState = {
  messages: MessageDto[];
  /** True from send start until a terminal outcome. The send button is disabled while true (Requirement 1.6). */
  sending: boolean;
  notice: ChatNotice | null;
  /** The last send that did not finish, kept for the resend button. */
  failed: PendingSend | null;
};

export const initialChatState: ChatState = { messages: [], sending: false, notice: null, failed: null };

export type ChatAction =
  | { type: "loaded"; messages: MessageDto[] }
  | { type: "send_started"; send: PendingSend; now: string }
  | { type: "delta"; messageId: string; accumulated: string }
  | { type: "finished"; send: PendingSend; outcome: StreamOutcome }
  | { type: "reset" };

export const assistantIdFor = (messageId: string): string => `${messageId}-a`;

export const DEADLINE_MESSAGE = "制限時間により応答が途中で打ち切られました。受信済みの内容は残しています。";

const ERROR_TEXT: Record<string, string> = {
  timeout: "AI からの応答が時間内に始まりませんでした。もう一度お試しください。",
  upstream_error: "応答の取得に失敗しました。もう一度お試しください。",
  rate_limited: "リクエストが多すぎます。しばらく時間をおいてから再試行してください。",
  refused: "安全性ポリシーにより、応答を生成できませんでした。",
  deadline: DEADLINE_MESSAGE,
  save_failed: "会話の保存に失敗しました。画面上の会話はそのまま残しています。",
  conversation_full: "この会話は件数の上限に達しました。新しい会話を始めてください。",
  not_found: "会話が見つかりません。",
  too_long: "本文が長すぎます。",
  empty: "本文を入力してください。",
};
export const INTERRUPTED_MESSAGE = "応答が中断されました。受信済みの内容は残しています。";

export function errorText(code: string): string {
  return ERROR_TEXT[code] ?? "エラーが発生しました。もう一度お試しください。";
}

// Codes where sending the same message again cannot help.
const NO_RESEND = new Set(["refused", "deadline", "conversation_full", "not_found", "too_long", "empty"]);

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "loaded":
      return { ...initialChatState, messages: action.messages };
    case "reset":
      return initialChatState;
    case "send_started": {
      const { messageId, content } = action.send;
      const aId = assistantIdFor(messageId);
      const kept = state.messages.filter((m) => m.id !== messageId && m.id !== aId);
      return {
        messages: [
          ...kept,
          { id: messageId, role: "user", content, createdAt: action.now },
          { id: aId, role: "assistant", content: "", createdAt: action.now },
        ],
        sending: true,
        notice: null,
        failed: null,
      };
    }
    case "delta": {
      const aId = assistantIdFor(action.messageId);
      return {
        ...state,
        messages: state.messages.map((m) => (m.id === aId ? { ...m, content: action.accumulated } : m)),
      };
    }
    case "finished": {
      const { send, outcome } = action;
      if (outcome.kind === "unauthorized") return initialChatState; // drop client state (Requirement 4.12)
      const aId = assistantIdFor(send.messageId);
      const text = outcome.text;
      // Keep what was received; drop an empty placeholder.
      const messages = state.messages.flatMap((m) =>
        m.id !== aId ? [m] : text === "" ? [] : [{ ...m, content: text }],
      );
      if (outcome.kind === "done" || outcome.kind === "aborted") {
        return { messages, sending: false, notice: null, failed: null };
      }
      const code = outcome.kind === "error" ? outcome.code : "interrupted";
      const retryable = outcome.kind === "error" ? outcome.retryable && !NO_RESEND.has(code) : true;
      // A cut-off with partial text was saved by the server; resend only makes sense when nothing arrived.
      const canResend = retryable && (text === "" || code === "save_failed");
      return {
        messages,
        sending: false,
        notice: {
          code,
          text: outcome.kind === "error" ? errorText(code) : INTERRUPTED_MESSAGE,
          canResend,
        },
        failed: canResend ? send : null,
      };
    }
  }
}
