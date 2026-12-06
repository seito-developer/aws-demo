import { z } from "zod";
import type { Conversation } from "./types";

const isoTime = z.iso.datetime({ offset: true });

const messageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  createdAt: isoTime,
});

const conversationSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  ownerId: z.string(),
  title: z.string(),
  createdAt: isoTime,
  updatedAt: isoTime,
  messages: z.array(messageSchema),
});

export type ParseResult =
  | { ok: true; value: Conversation }
  | { ok: false; error: { path: string; message: string } };

export function serializeConversation(c: Conversation): string {
  return JSON.stringify({
    schemaVersion: 1,
    id: c.id,
    ownerId: c.ownerId,
    title: c.title,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    messages: c.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
    })),
  });
}

/** `["messages", 2, "role"]` を `messages[2].role` にする。ルートは `$`。 */
function formatPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "$";
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out === "" ? String(seg) : `.${String(seg)}`;
  }
  return out;
}

/** 例外を投げない。成功時の値に `schemaVersion` は含めない。 */
export function parseConversation(json: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return {
      ok: false,
      error: { path: "$", message: e instanceof Error ? e.message : "invalid JSON" },
    };
  }
  const result = conversationSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    return { ok: false, error: { path: formatPath(issue.path), message: issue.message } };
  }
  const { schemaVersion: _v, ...value } = result.data;
  return { ok: true, value };
}
