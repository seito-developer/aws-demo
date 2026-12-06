// Shared layout of Chat_Page, Session_List_Page and Settings_Page (task 10.3).
// The page body is only rendered after the session AND the finished second step are confirmed (Requirement 8.22).
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppNav } from "../../components/AppNav";
import "../../components/ui.css";
import { appRedirectTarget, resolveAuthState } from "../../lib/appAuth";
import { defaultProtectedDeps } from "../../lib/protectedRoute";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const h = await headers();
  const request = new Request("http://localhost/", { headers: { cookie: h.get("cookie") ?? "" } });
  const state = await resolveAuthState(request, defaultProtectedDeps());
  const target = appRedirectTarget(state);
  if (target) redirect(target);
  return (
    <div className="app-shell">
      <AppNav />
      <main className="app-main">{children}</main>
    </div>
  );
}
