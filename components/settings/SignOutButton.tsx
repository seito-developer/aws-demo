"use client";
import { useState, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "../auth/AuthMessage";
import type { Notice } from "../auth/authActions";
import { button } from "../auth/styles";
import { submitSignOut } from "./settingsActions";

export function SignOutButton({
  api = createAuthApi(),
  // A full navigation drops every in-memory state of the chat UI (Requirement 4.12).
  navigate = (to: string) => window.location.assign(to),
}: {
  api?: AuthApi;
  navigate?: (to: string) => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>();
  async function onClick(): Promise<void> {
    setBusy(true);
    const r = await submitSignOut(api);
    setBusy(false);
    if (r.ok) navigate("/login");
    else setNotice(r.notice);
  }
  return (
    <section aria-label="サインアウト" className="card settings-section">
      <h2 className="form-title">サインアウト</h2>
      <p className="muted" style={{ margin: 0 }}>この端末からサインアウトします。</p>
      <button type="button" onClick={onClick} disabled={busy} className="btn" style={{ ...button, alignSelf: "flex-start" }}>サインアウト</button>
      <AuthMessage notice={notice} />
    </section>
  );
}
