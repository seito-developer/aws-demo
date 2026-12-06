"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "./AuthMessage";
import { submitSignUp, type Notice } from "./authActions";
import { button, field, form, input } from "./styles";

export function SignUpForm({ api = createAuthApi() }: { api?: AuthApi }): ReactElement {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>();

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    const result = await submitSignUp(api, email, password);
    setPassword("");
    if (result.kind === "success") setEmail("");
    setNotice(result);
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} style={form} aria-label="サインアップ">
      <div style={field}>
        <label className="form-label" htmlFor="signup-email">メールアドレス</label>
        <input id="signup-email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="form-input" style={input} />
      </div>
      <div style={field}>
        <label className="form-label" htmlFor="signup-password">パスワード（8文字以上）</label>
        <input id="signup-password" name="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="form-input" style={input} />
      </div>
      <button type="submit" disabled={busy} className="btn btn--primary btn--block" style={button}>{busy ? "送信中…" : "サインアップ"}</button>
      <AuthMessage notice={notice} />
    </form>
  );
}
