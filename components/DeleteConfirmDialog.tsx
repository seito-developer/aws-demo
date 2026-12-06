"use client";
// Delete confirmation (Requirement 4.5).
export function DeleteConfirmDialog({
  title,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
      <div className="dialog__box">
        <p id="delete-title">「{title}」を削除しますか？ 元に戻せません。</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            キャンセル
          </button>
          <button type="button" className="btn btn--danger" onClick={onConfirm} disabled={busy}>
            削除する
          </button>
        </div>
      </div>
    </div>
  );
}
