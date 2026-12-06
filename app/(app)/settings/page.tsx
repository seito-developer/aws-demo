import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AccountInfo } from "../../../components/settings/AccountInfo";
import { ChangePasswordForm } from "../../../components/settings/ChangePasswordForm";
import { SignOutButton } from "../../../components/settings/SignOutButton";
import { page } from "../../../components/auth/styles";
import { loadConfig } from "../../../lib/config";

/** Works inside app/(app)/layout.tsx (AppNav, route guard). The layout decides access; this page only needs the email. */
export default async function SettingsPage() {
  const config = loadConfig();
  const auth = createServerAuth({
    baseUrl: `${config.backendUrl.replace(/\/$/, "")}/auth`,
    publishableKey: config.backendPublishableKey,
    cookies: await cookies(),
  });
  const { data, error } = await auth.getSession();
  if (error || !data.session) redirect("/login");
  return (
    <div style={{ ...page, maxWidth: 640, marginLeft: 0 }}>
      <h1 className="page-title">設定</h1>
      <AccountInfo email={data.session.user.email ?? ""} />
      <SignOutButton />
      <ChangePasswordForm />
    </div>
  );
}
