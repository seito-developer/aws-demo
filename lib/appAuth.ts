// Server-side only. Authentication check for the (app) layout (task 10.3).
// `authenticated` only when the session is valid AND user_security.second_step_enrolled is true (Requirement 8.22).
import { decideRoute, type AuthState } from "@app/core";
import { JwtExpiredError, type ProtectedDeps } from "./protectedRoute";

export type AppAuthDeps = Pick<ProtectedDeps, "getSession" | "isEnrolled">;

export async function resolveAuthState(request: Request, deps: AppAuthDeps): Promise<AuthState> {
  let user = await deps.getSession(request, false);
  if (!user) return "anonymous";
  try {
    return (await deps.isEnrolled(user)) ? "authenticated" : "anonymous";
  } catch (e) {
    if (!(e instanceof JwtExpiredError)) throw e;
  }
  // Expired JWT: read the session again once (new JWT) and retry once.
  user = await deps.getSession(request, true);
  if (!user) return "anonymous";
  try {
    return (await deps.isEnrolled(user)) ? "authenticated" : "anonymous";
  } catch (e) {
    if (e instanceof JwtExpiredError) return "anonymous";
    throw e;
  }
}

/** Where to send the browser, or null to render. `/login?reset=1` makes the proxy clear the unusable cookie. */
export function appRedirectTarget(state: AuthState): string | null {
  const decision = decideRoute("/chat", state);
  return decision.kind === "redirect" ? "/login?reset=1" : null;
}
