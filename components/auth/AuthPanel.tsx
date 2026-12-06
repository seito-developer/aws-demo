"use client";
import { useState, type ReactElement } from "react";
import { createAuthApi, type AuthApi } from "../../lib/authApi";
import { AuthMessage } from "./AuthMessage";
import { ExpiredLinkNotice } from "./ExpiredLinkNotice";
import { SignInForm } from "./SignInForm";
import { SignUpForm } from "./SignUpForm";
import { VerificationCodeForm } from "./VerificationCodeForm";
import { VERIFIED_NOTE, type Notice } from "./authActions";
import { button, page } from "./styles";

export type AuthStep = "sign_in" | "sign_up" | "code";

/** The whole Auth_Page body. State: which form shows (`sign_in` / `sign_up` / `code`), the resend time, one notice. */
export function AuthPanel({
  api = createAuthApi(),
  verified = false,
  linkExpired = false,
  initialStep = "sign_in",
  navigate = (to: string) => window.location.assign(to),
}: {
  api?: AuthApi;
  verified?: boolean;
  linkExpired?: boolean;
  initialStep?: AuthStep;
  navigate?: (to: string) => void;
}): ReactElement {
  const [step, setStep] = useState<AuthStep>(initialStep);
  const [resendAt, setResendAt] = useState<number | undefined>();
  const [restartNotice, setRestartNotice] = useState<Notice | undefined>();

  return (
    <div className="auth-screen">
      <main style={page}>
        <div className="auth-brand">
          <span className="brand__mark brand__mark--large" aria-hidden="true">AI</span>
          <h1 className="auth-title">AI チャット</h1>
        </div>
        {verified ? <AuthMessage notice={{ kind: "success", text: VERIFIED_NOTE }} /> : null}
        {linkExpired ? <ExpiredLinkNotice api={api} /> : null}
        {step === "code" ? (
          <VerificationCodeForm
            api={api}
            resendAvailableAt={resendAt}
            onRestart={(n) => {
              setRestartNotice(n);
              setStep("sign_in");
            }}
            onSuccess={() => navigate("/chat")}
          />
        ) : (
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 24, minWidth: 0 }}>
            <div className="segmented">
              <button type="button" className="segmented__item" style={button} aria-pressed={step === "sign_in"} onClick={() => setStep("sign_in")}>サインイン</button>
              <button type="button" className="segmented__item" style={button} aria-pressed={step === "sign_up"} onClick={() => setStep("sign_up")}>サインアップ</button>
            </div>
            {step === "sign_in" ? (
              <SignInForm
                api={api}
                initialNotice={restartNotice}
                onCodeStep={(at) => {
                  setResendAt(at);
                  setRestartNotice(undefined);
                  setStep("code");
                }}
              />
            ) : (
              <SignUpForm api={api} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
