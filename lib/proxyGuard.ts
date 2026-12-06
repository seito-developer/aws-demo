// Pure core of proxy.ts (task 10.1). Only the presence of a session cookie decides: no network, no OpenAI (the proxy is time-limited).
import { decideRoute, type AuthState } from "@app/core";

export type GuardInput = {
  pathname: string;
  /** Query string with or without the leading `?`. */
  search: string;
  cookies: { name: string; value: string }[];
};

export type GuardResult =
  | { action: "next"; clearCookies: string[] }
  | { action: "redirect"; to: "/login" | "/chat" };

/** The backend names its session cookie with a `session_token` suffix (see lib/authCookies.ts). */
function sessionCookieNames(cookies: GuardInput["cookies"]): string[] {
  return cookies.filter((c) => c.name.endsWith("session_token") && c.value !== "").map((c) => c.name);
}

export function guard(input: GuardInput): GuardResult {
  const names = sessionCookieNames(input.cookies);
  // `/login?reset=1`: the (app) layout or the API found the session unusable (expired, or second step not done).
  // Without this the cookie would bounce /login -> /chat -> /login forever. Clear the cookie and show the login page.
  if (input.pathname === "/login" && new URLSearchParams(input.search).get("reset") === "1") {
    return { action: "next", clearCookies: names };
  }
  const state: AuthState = names.length > 0 ? "authenticated" : "anonymous";
  const decision = decideRoute(input.pathname, state);
  return decision.kind === "redirect" ? { action: "redirect", to: decision.to } : { action: "next", clearCookies: [] };
}
