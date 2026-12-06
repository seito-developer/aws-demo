"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "../auth/AuthMessage";
import type { Notice } from "../auth/authActions";
import { button, field, form, input } from "../auth/styles";
import { submitPasswordChange } from "./settingsActions";

export function ChangePasswordForm({ api = createAuthApi() }: { api?: AuthApi }): ReactElement {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>();

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    const result = await submitPasswordChange(api, current, next);
    // Both values are dropped after every submit, success or not (Requirement 10.6 / task 10.7).
    setCurrent("");
    setNext("");
    setNotice(result);
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="card" style={form} aria-label="パスワードの変更">
      <h2 className="form-title">パスワードの変更</h2>
      <div style={field}>
        <label className="form-label" htmlFor="current-password">現在のパスワード</label>
        <input id="current-password" name="currentPassword" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className="form-input" style={input} />
      </div>
      <div style={field}>
        <label className="form-label" htmlFor="new-password">新しいパスワード（8文字以上）</label>
        <input id="new-password" name="newPassword" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className="form-input" style={input} />
      </div>
      <button type="submit" disabled={busy} className="btn btn--primary" style={{ ...button, alignSelf: "flex-start" }}>{busy ? "変更中…" : "パスワードを変更"}</button>
      <AuthMessage notice={notice} />
    </form>
  );
}
