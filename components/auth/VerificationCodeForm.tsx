"use client";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "./AuthMessage";
import { CODE_TTL_NOTE, remainingSeconds, submitCode, submitResend, type Notice } from "./authActions";
import { button, field, form, input, row } from "./styles";

export function VerificationCodeForm({
  api = createAuthApi(),
  resendAvailableAt,
  nowMs = Date.now(),
  onRestart,
  onSuccess,
}: {
  api?: AuthApi;
  /** Epoch ms from the server: the earliest time a new code may be requested. */
  resendAvailableAt?: number;
  nowMs?: number;
  /** Back to the first sign-in step (too many wrong codes, ticket gone). */
  onRestart: (notice: Notice) => void;
  onSuccess: () => void;
}): ReactElement {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>();
  const [availableAt, setAvailableAt] = useState<number | undefined>(resendAvailableAt);
  const [now, setNow] = useState(nowMs);
  const [canResend, setCanResend] = useState(true);

  const remaining = remainingSeconds(availableAt, now);

  useEffect(() => {
    if (availableAt === undefined || remainingSeconds(availableAt, Date.now()) === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [availableAt]);

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    const result = await submitCode(api, code);
    setCode("");
    setBusy(false);
    if (result.next === "done") onSuccess();
    else if (result.next === "restart") onRestart(result.notice);
    else {
      setNotice(result.notice);
      setCanResend(result.canResend);
    }
  }

  async function onResend(): Promise<void> {
    setBusy(true);
    const t = Date.now();
    const result = await submitResend(api, t);
    setBusy(false);
    setNow(t);
    if (result.next === "restart") return onRestart(result.notice);
    setNotice(result.notice);
    if (result.next === "sent" || result.next === "wait") setAvailableAt(result.resendAvailableAt);
    if (result.next === "sent") setCanResend(true);
  }

  return (
    <form onSubmit={onSubmit} className="card" style={form} aria-label="確認コードの入力">
      <p className="muted" style={{ margin: 0 }}>メールに届いた確認コードを入力してください。{CODE_TTL_NOTE}</p>
      <div style={field}>
        <label className="form-label" htmlFor="code">確認コード</label>
        <input id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} className="form-input" style={input} />
      </div>
      <div style={row}>
        <button type="submit" disabled={busy} className="btn btn--primary" style={button}>{busy ? "確認中…" : "確認する"}</button>
        {canResend ? (
          <button type="button" onClick={onResend} disabled={busy || remaining > 0} className="btn" style={button}>
            {remaining > 0 ? `コードを再送（あと${remaining}秒）` : "コードを再送"}
          </button>
        ) : null}
      </div>
      <AuthMessage notice={notice} />
    </form>
  );
}
