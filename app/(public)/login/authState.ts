// Server only. Same rule as the (app) layout: signed in AND second step done, else anonymous.
import { decideRoute, type RouteDecision } from "@app/core";
import { cookies } from "next/headers";
import { defaultProtectedDeps } from "../../../lib/protectedRoute";

export async function decideLoginRoute(): Promise<RouteDecision> {
  const jar = await cookies();
  const request = new Request("http://localhost/login", { headers: { cookie: jar.toString() } });
  let authenticated = false;
  try {
    const deps = defaultProtectedDeps();
    const user = await deps.getSession(request, false);
    authenticated = user !== null && (await deps.isEnrolled(user));
  } catch {
    // Backend unreachable or an expired JWT: show the sign-in form instead of failing the page.
    authenticated = false;
  }
  return decideRoute("/login", authenticated ? "authenticated" : "anonymous");
}
