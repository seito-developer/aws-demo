import { redirect } from "next/navigation";
import { AuthPanel } from "../../../components/auth/AuthPanel";
import { decideLoginRoute } from "./authState";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** `?verified=1` after the confirmation link. An expired link comes back with `?error=...` (destination unconfirmed, spec unknown 6). */
export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  // `?reset=1` is the proxy's loop guard for stale cookies: always show the form, never redirect to /chat.
  if (params.reset !== "1") {
    const decision = await decideLoginRoute();
    if (decision.kind === "redirect") redirect(decision.to);
  }
  const verified = params.verified === "1";
  const linkExpired = !verified && params.error !== undefined;
  return <AuthPanel verified={verified} linkExpired={linkExpired} />;
}
