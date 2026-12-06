import type { ReactElement } from "react";
import { message } from "../auth/styles";

/** Shows the signed-in address (Requirement 10.1). Plain text node: React escapes it. */
export function AccountInfo({ email }: { email: string }): ReactElement {
  return (
    <section aria-label="アカウント">
      <h2>アカウント</h2>
      <p style={message}>
        サインイン中のメールアドレス: <strong data-testid="account-email">{email}</strong>
      </p>
    </section>
  );
}
