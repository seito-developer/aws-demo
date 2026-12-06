"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "./AuthMessage";
import { submitSignIn, type Notice } from "./authActions";
import { button, field, form, input } from "./styles";

export function SignInForm({
  api = createAuthApi(),
  onCodeStep,
  initialNotice,
}: {
  api?: AuthApi;
  /** Called after the server sent a code. `resendAvailableAt` is epoch ms. */
  onCodeStep: (resendAvailableAt: number | undefined) => void;
  initialNotice?: Notice;
}): ReactElement {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>(initialNotice);

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    const result = await submitSignIn(api, email, password);
    setPassword("");
    setBusy(false);
    if (result.next === "code") onCodeStep(result.resendAvailableAt);
    else setNotice(result.notice);
  }

  return (
    <form onSubmit={onSubmit} style={form} aria-label="サインイン">
      <div style={field}>
        <label className="form-label" htmlFor="signin-email">メールアドレス</label>
        <input id="signin-email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="form-input" style={input} />
      </div>
      <div style={field}>
        <label className="form-label" htmlFor="signin-password">パスワード</label>
        <input id="signin-password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="form-input" style={input} />
      </div>
      <button type="submit" disabled={busy} className="btn btn--primary btn--block" style={button}>{busy ? "確認中…" : "サインイン"}</button>
      <AuthMessage notice={notice} />
    </form>
  );
}
