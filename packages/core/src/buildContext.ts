import type { Message, Role } from "./types";

export type ContextMessage = { role: "system" | Role; content: string };

/**
 * 先頭に System_Prompt、続けて履歴の新しい側の連続部分を、入力上限に収まる範囲で返す。
 * System_Prompt 単独で上限を超える場合も、先頭には必ず置く。その場合は履歴を含めない。
 */
export function buildContext(
  systemPrompt: string,
  history: Message[],
  maxInputTokens: number,
  countTokens: (text: string) => number,
): ContextMessage[] {
  let used: number = countTokens(systemPrompt);
  let start: number = history.length;
  for (let i = history.length - 1; i >= 0; i--) {
    const cost: number = countTokens(history[i].content);
    if (used + cost > maxInputTokens) break;
    used += cost;
    start = i;
  }
  return [
    { role: "system", content: systemPrompt },
    ...history.slice(start).map((m): ContextMessage => ({ role: m.role, content: m.content })),
  ];
}

const MAX_ID_ATTEMPTS = 1000;

/** `existing` に含まれない識別子を返す。`random` が重複し続ける場合は例外を投げる。 */
export function newConversationId(
  existing: ReadonlySet<string>,
  random: () => string,
): string {
  for (let i = 0; i < MAX_ID_ATTEMPTS; i++) {
    const id: string = random();
    if (!existing.has(id)) return id;
  }
  throw new Error("newConversationId: could not generate a unique id");
}
