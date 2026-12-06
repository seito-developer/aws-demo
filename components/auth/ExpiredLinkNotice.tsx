"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "./AuthMessage";
import { EXPIRED_LINK_NOTE, submitVerificationEmail, type Notice } from "./authActions";
import { button, field, form, input } from "./styles";

/** Shown when the confirmation link was opened after its 600 seconds (Requirement 8.3). */
export function ExpiredLinkNotice({ api = createAuthApi() }: { api?: AuthApi }): ReactElement {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>({ kind: "error", text: EXPIRED_LINK_NOTE });

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setNotice(await submitVerificationEmail(api, email));
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="card" style={form} aria-label="確認メールの再送">
      <AuthMessage notice={notice} />
      <div style={field}>
        <label className="form-label" htmlFor="resend-email">メールアドレス</label>
        <input id="resend-email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="form-input" style={input} />
      </div>
      <button type="submit" disabled={busy} className="btn" style={button}>確認メールを再送</button>
    </form>
  );
}
