import type { ReactElement } from "react";
import { message } from "../auth/styles";

/** Shows the signed-in address (Requirement 10.1). Plain text node: React escapes it. */
export function AccountInfo({ email }: { email: string }): ReactElement {
  return (
    <section aria-label="アカウント" className="card settings-section">
      <h2 className="form-title">アカウント</h2>
      <p style={{ ...message, padding: 0 }} className="muted">
        サインイン中のメールアドレス: <strong className="account-email" data-testid="account-email">{email}</strong>
      </p>
    </section>
  );
}
