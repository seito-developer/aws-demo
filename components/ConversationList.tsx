"use client";
// Session_List_Page body (task 10.6, Requirements 4.2, 4.3, 4.5, 4.12).
import Link from "next/link";
import { useEffect, useState } from "react";
import { sortConversationsForList } from "../packages/core/src/sortConversations";
import { UnauthorizedError, apiClient, type ConversationSummary } from "../lib/apiClient";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";

export const UNTITLED = "（無題の会話）";

/** Rows as shown: newest update first. */
export function ListRows({ items, onDelete }: { items: ConversationSummary[]; onDelete: (c: ConversationSummary) => void }) {
  if (items.length === 0) return <p className="muted empty-state">保存された会話はありません。</p>;
  return (
    <ul className="conversation-list">
      {sortConversationsForList(items.map((c) => ({ ...c, ownerId: "", messages: [] }))).map((c) => (
        <li key={c.id} className="conversation-list__row">
          <Link href={`/chat/${encodeURIComponent(c.id)}`} className="conversation-list__link">
            <span className="conversation-list__title">{c.title || UNTITLED}</span>
            <span className="conversation-list__date">{new Date(c.updatedAt).toLocaleString("ja-JP")}</span>
          </Link>
          <button type="button" className="btn btn--small btn--ghost" onClick={() => onDelete(c)} aria-label={`${c.title || UNTITLED}を削除`}>
            削除
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ConversationList() {
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<ConversationSummary | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .listConversations()
      .then((list) => !cancelled && setItems(list))
      .catch((e: unknown) => {
        if (!cancelled && !(e instanceof UnauthorizedError)) setError("会話の一覧を読み込めませんでした。");
      });
    return () => {
      cancelled = true;
      setItems(null); // no conversation data stays in client state after leaving
    };
  }, []);

  async function confirmDelete(): Promise<void> {
    if (!target) return;
    setBusy(true);
    try {
      await apiClient.deleteConversation(target.id);
      setItems((prev) => (prev ?? []).filter((c) => c.id !== target.id));
      setError(null);
    } catch (e) {
      if (!(e instanceof UnauthorizedError)) setError("削除できませんでした。もう一度お試しください。");
    } finally {
      setBusy(false);
      setTarget(null);
    }
  }

  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">会話一覧</h1>
      </div>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? (
        <p className="muted" role="status">
          読み込み中…
        </p>
      ) : null}
      {items ? <ListRows items={items} onDelete={setTarget} /> : null}
      {target ? (
        <DeleteConfirmDialog title={target.title || UNTITLED} busy={busy} onConfirm={() => void confirmDelete()} onCancel={() => setTarget(null)} />
      ) : null}
    </section>
  );
}
