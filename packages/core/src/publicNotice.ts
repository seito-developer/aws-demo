export type PublicNoticeKind = "sign_up" | "verification_email_resend" | "second_step_resend";

const MESSAGES: Record<PublicNoticeKind, string> = {
  sign_up: "確認メールを送信しました。メールを確認してください。",
  verification_email_resend: "確認メールを再送しました。届かない場合は、しばらくしてからやり直してください。",
  second_step_resend: "確認コードを再送しました。届かない場合は、しばらくしてからやり直してください。",
};

// Requirement 8.5, 8.18。registered は意図的に使わない。
export function publicNotice(
  kind: PublicNoticeKind,
  _registered: boolean,
): { status: 200; message: string } {
  return { status: 200, message: MESSAGES[kind] };
}
