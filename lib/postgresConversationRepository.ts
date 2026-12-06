import type { Conversation, Message } from "@app/core";
import {
  ConversationLimitError,
  MAX_MESSAGES_PER_CONVERSATION,
  type ConversationRepository,
} from "./conversationRepository";
import type { UserDataClient } from "./userDataClient";

type ConversationRow = {
  id: string;
  owner_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};
type MessageRow = {
  client_message_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
};

const CONVERSATION_COLUMNS = "id,owner_id,title,created_at,updated_at";
const MESSAGE_COLUMNS = "client_message_id,role,content,created_at";

function fail(action: string, error: { message: string }): never {
  throw new Error(`conversation ${action} failed: ${error.message}`);
}

function toConversation(row: ConversationRow, messages: Message[]): Conversation {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messages,
  };
}

/**
 * ユーザーの JWT で作った Data API クライアントを受け取る。所有者と 2 段階認証の確認は RLS が行う。
 * `ownerId` の絞り込みは二重の防御で、RLS の代わりではない。
 * Message の `id` は `messages.client_message_id` に保存する（DB の uuid 主キーは使わない）。
 */
export class PostgresConversationRepository implements ConversationRepository {
  constructor(private readonly client: UserDataClient) {}

  /** 一覧用。messages は空で返す（開くときに get で読む）。 */
  async list(ownerId: string): Promise<Conversation[]> {
    const { data, error } = await this.client
      .from("conversations")
      .select(CONVERSATION_COLUMNS)
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false });
    if (error) fail("list", error);
    return ((data ?? []) as ConversationRow[]).map((r) => toConversation(r, []));
  }

  async get(ownerId: string, id: string): Promise<Conversation | null> {
    const conv = await this.client
      .from("conversations")
      .select(CONVERSATION_COLUMNS)
      .eq("id", id)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (conv.error) fail("get", conv.error);
    if (conv.data === null) return null;

    const msgs = await this.client
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("conversation_id", id)
      .order("created_at", { ascending: true });
    if (msgs.error) fail("get", msgs.error);
    const messages: Message[] = ((msgs.data ?? []) as MessageRow[]).map((m) => ({
      id: m.client_message_id,
      role: m.role,
      content: m.content,
      createdAt: m.created_at,
    }));
    return toConversation(conv.data as ConversationRow, messages);
  }

  /**
   * 会話を upsert し、Message を 1 回の配列 INSERT で保存する。
   * (conversation_id, client_message_id) が重複する行は無視するので、再送信しても増えない。
   * shortcut: 会話の全 Message を毎回送る。上限 200 件なので許容。大きくなるなら新しい Message だけ送る。
   */
  async put(conversation: Conversation): Promise<void> {
    if (conversation.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
      throw new ConversationLimitError();
    }
    // owner_id は送らない。default auth.uid() が入り、RLS の with check が所有者を確かめる。
    const conv = await this.client.from("conversations").upsert({
      id: conversation.id,
      title: conversation.title,
      created_at: conversation.createdAt,
    });
    if (conv.error) fail("put", conv.error);
    if (conversation.messages.length === 0) return;

    const rows = conversation.messages.map((m) => ({
      conversation_id: conversation.id,
      client_message_id: m.id,
      role: m.role,
      content: m.content,
      created_at: m.createdAt,
    }));
    const res = await this.client
      .from("messages")
      .upsert(rows, { onConflict: "conversation_id,client_message_id", ignoreDuplicates: true });
    if (res.error) fail("put", res.error);
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("conversations")
      .delete()
      .eq("id", id)
      .eq("owner_id", ownerId)
      .select("id");
    if (error) fail("delete", error);
    return (data ?? []).length > 0;
  }
}
