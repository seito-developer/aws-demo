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
    <form onSubmit={onSubmit} style={form} aria-label="パスワードの変更">
      <h2>パスワードの変更</h2>
      <div style={field}>
        <label htmlFor="current-password">現在のパスワード</label>
        <input id="current-password" name="currentPassword" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} style={input} />
      </div>
      <div style={field}>
        <label htmlFor="new-password">新しいパスワード（8文字以上）</label>
        <input id="new-password" name="newPassword" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} style={input} />
      </div>
      <button type="submit" disabled={busy} style={button}>{busy ? "変更中…" : "パスワードを変更"}</button>
      <AuthMessage notice={notice} />
    </form>
  );
}
