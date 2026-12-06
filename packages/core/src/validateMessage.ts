export const MAX_MESSAGE_LENGTH = 4000 as const;

export type MessageValidation =
  | { ok: true }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "too_long"; length: number; max: 4000 };

/** 長さはコードポイント数で数える（絵文字などを 1 文字として扱う）。 */
export function validateMessage(body: string): MessageValidation {
  if (body.trim().length === 0) {
    return { ok: false, reason: "empty" };
  }
  const length: number = Array.from(body).length;
  if (length > MAX_MESSAGE_LENGTH) {
    return { ok: false, reason: "too_long", length, max: MAX_MESSAGE_LENGTH };
  }
  return { ok: true };
}

/** 断片を順に連結する。先頭 k 個だけが必要な呼び出し側は `chunks.slice(0, k)` を渡す。 */
export function accumulateChunks(chunks: readonly string[]): string {
  return chunks.join("");
}
