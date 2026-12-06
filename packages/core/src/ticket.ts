import { createCipheriv, createDecipheriv } from "node:crypto";

export interface TicketPayload {
  emailHash: string;
  kind: "second_step" | "enrollment";
  /* kind が enrollment のときだけ */
  pendingSession?: { name: string; value: string };
  /* kind が second_step のときだけ */
  twoFactorCookies?: { name: string; value: string }[];
}

export type OpenTicketResult =
  | { ok: true; payload: TicketPayload }
  | { ok: false; reason: "invalid" | "expired" };

const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;

// 形式: base64url(iv(12) | tag(16) | ciphertext)。平文は JSON {p, iat, exp}。
// Requirement 8.7, 8.8
export function sealTicket(
  payload: TicketPayload,
  key: Uint8Array,
  nowMs: number,
  ttlMs: number,
  randomIv: () => Uint8Array,
): string {
  if (key.length !== KEY_LENGTH) throw new Error("ticket key must be 32 bytes");
  const iv = randomIv();
  if (iv.length !== IV_LENGTH) throw new Error("ticket iv must be 12 bytes");
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plain = JSON.stringify({ p: payload, iat: nowMs, exp: nowMs + ttlMs });
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function openTicket(token: string, key: Uint8Array, nowMs: number): OpenTicketResult {
  const invalid = { ok: false, reason: "invalid" } as const;
  if (key.length !== KEY_LENGTH) return invalid;
  const raw = Buffer.from(token, "base64url");
  // 正規形でない文字列（末尾ビットだけの改変など）も拒否する
  if (raw.toString("base64url") !== token || raw.length < IV_LENGTH + TAG_LENGTH) return invalid;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_LENGTH));
    decipher.setAuthTag(raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
    const plain = Buffer.concat([
      decipher.update(raw.subarray(IV_LENGTH + TAG_LENGTH)),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(plain) as { p: TicketPayload; exp: number };
    if (typeof parsed.exp !== "number") return invalid;
    if (nowMs > parsed.exp) return { ok: false, reason: "expired" };
    return { ok: true, payload: parsed.p };
  } catch {
    return invalid;
  }
}
