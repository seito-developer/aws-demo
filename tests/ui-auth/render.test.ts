import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AuthPanel } from "../../components/auth/AuthPanel";
import { VerificationCodeForm } from "../../components/auth/VerificationCodeForm";
import { AccountInfo } from "../../components/settings/AccountInfo";
import { ChangePasswordForm } from "../../components/settings/ChangePasswordForm";
import { SignOutButton } from "../../components/settings/SignOutButton";
import { fakeApi } from "./helpers";

const noop = () => undefined;

describe("Auth_Page screens", () => {
  it("default: sign-in form with password input hidden", () => {
    const html = renderToString(h(AuthPanel, { api: fakeApi() }));
    expect(html).toContain("サインイン");
    expect(html).toMatch(/type="password"/);
    expect(html).not.toContain("確認コードを入力");
  });
  it("sign-up form shows the 8-character rule", () => {
    const html = renderToString(h(AuthPanel, { api: fakeApi(), initialStep: "sign_up" }));
    expect(html).toContain("8文字以上");
  });
  it("verified=1 shows the confirmed notice", () => {
    expect(renderToString(h(AuthPanel, { api: fakeApi(), verified: true }))).toContain("メールアドレスの確認が完了しました");
  });
  it("expired link shows the expired notice and the resend action", () => {
    const html = renderToString(h(AuthPanel, { api: fakeApi(), linkExpired: true }));
    expect(html).toContain("有効期限が切れました");
    expect(html).toContain("確認メールを再送");
  });
  it("code step: input and the 3-minute note", () => {
    const code = renderToString(h(VerificationCodeForm, { api: fakeApi(), onRestart: noop, onSuccess: noop }));
    expect(code).toContain("3分");
    expect(code).toContain("one-time-code");
  });
});

describe("resend button and remaining seconds (8.16)", () => {
  it("under cooldown: disabled with the seconds", () => {
    const html = renderToString(h(VerificationCodeForm, { api: fakeApi(), nowMs: 1_000_000, resendAvailableAt: 1_030_000, onRestart: noop, onSuccess: noop }));
    expect(html).toContain("あと30秒");
    expect(html).toMatch(/<button type="button" disabled=""/);
  });
  it("after cooldown: enabled", () => {
    const html = renderToString(h(VerificationCodeForm, { api: fakeApi(), nowMs: 1_030_000, resendAvailableAt: 1_030_000, onRestart: noop, onSuccess: noop }));
    expect(html).not.toContain("あと");
    expect(html).toMatch(/<button type="button"(?! disabled)/);
  });
});

describe("Settings_Page parts (10.1, 10.6)", () => {
  it("shows the email, escaped", () => {
    const html = renderToString(h(AccountInfo, { email: "a<script>@example.com" }));
    expect(html).toContain("a&lt;script&gt;@example.com");
    expect(html).not.toContain("<script>");
  });
  it("password inputs are masked and carry no value", () => {
    const html = renderToString(h(ChangePasswordForm, { api: fakeApi() }));
    expect(html.match(/type="password"/g)?.length).toBe(2);
    expect(html).not.toMatch(/value="[^"]/);
  });
  it("sign-out button renders", () => {
    expect(renderToString(h(SignOutButton, { api: fakeApi(), navigate: noop }))).toContain("サインアウト");
  });
});
