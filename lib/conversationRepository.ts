import { sortConversationsForList, type Conversation } from "@app/core";

/** 1 会話あたりの Message 数の上限（design.md の Data Models）。 */
export const MAX_MESSAGES_PER_CONVERSATION = 200;

export class ConversationLimitError extends Error {
  constructor(readonly limit: number = MAX_MESSAGES_PER_CONVERSATION) {
    super(`conversation has more than ${limit} messages`);
    this.name = "ConversationLimitError";
  }
}

export interface ConversationRepository {
  /** 所有者の会話を updatedAt の降順で返す。実装によっては messages が空（一覧用）。 */
  list(ownerId: string): Promise<Conversation[]>;
  /** 所有者が違う、または存在しない場合は null。 */
  get(ownerId: string, id: string): Promise<Conversation | null>;
  /** 保存する。Message が上限を超える場合は ConversationLimitError。 */
  put(conversation: Conversation): Promise<void>;
  /** 削除できたら true。所有者が違う、または存在しない場合は false。 */
  delete(ownerId: string, id: string): Promise<boolean>;
}

/** テスト用。キーは会話 id。 */
export class InMemoryConversationRepository implements ConversationRepository {
  private readonly store = new Map<string, Conversation>();

  async list(ownerId: string): Promise<Conversation[]> {
    const own: Conversation[] = [...this.store.values()]
      .filter((c) => c.ownerId === ownerId)
      .map(clone);
    return sortConversationsForList(own);
  }

  async get(ownerId: string, id: string): Promise<Conversation | null> {
    const c = this.store.get(id);
    return c !== undefined && c.ownerId === ownerId ? clone(c) : null;
  }

  async put(conversation: Conversation): Promise<void> {
    if (conversation.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
      throw new ConversationLimitError();
    }
    const existing = this.store.get(conversation.id);
    // 他人の会話は上書きできない（RLS と同じ結果）。
    if (existing !== undefined && existing.ownerId !== conversation.ownerId) {
      throw new Error("conversation not found");
    }
    this.store.set(conversation.id, clone(conversation));
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const c = this.store.get(id);
    if (c === undefined || c.ownerId !== ownerId) return false;
    return this.store.delete(id);
  }
}

function clone(c: Conversation): Conversation {
  return { ...c, messages: c.messages.map((m) => ({ ...m })) };
}
