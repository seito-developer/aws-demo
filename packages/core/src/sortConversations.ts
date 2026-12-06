import type { Conversation, Message } from "./types";

function compareTime(a: string, b: string): number {
  const ta: number = Date.parse(a);
  const tb: number = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `updatedAt` の降順。同時刻は元の順序を保つ。入力は変更しない。 */
export function sortConversationsForList(c: Conversation[]): Conversation[] {
  return [...c].sort((x, y) => compareTime(y.updatedAt, x.updatedAt));
}

/** `createdAt` の昇順。同時刻は元の順序を保つ。入力は変更しない。 */
export function sortMessagesForDisplay(m: Message[]): Message[] {
  return [...m].sort((x, y) => compareTime(x.createdAt, y.createdAt));
}
