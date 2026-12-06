// Server-side only. Common handling for protected routes (task 7.1).
//
// PUBLIC API (keep small):
//   protectedRoute(handler, deps?) -> (request, routeCtx?) => Promise<Response>
//     handler(ctx: ProtectedContext) runs only for a signed-in user whose second step is done.
//       ctx.request    the incoming Request
//       ctx.user       { id, jwt }  (jwt: use with createUserDataClient for RLS-checked Data API calls)
//       ctx.requestId  per-request id (also in logs)
//       ctx.params     route params, already awaited ({} when the route has none)
//       ctx.logError(errorType, context?)  one JSON line via core formatErrorLog (never pass message text, codes, cookies)
//     No session / expired session  -> 401 {"error":"unauthorized"}
//     Second step not done          -> 401 {"error":"second_step_required"}
//     Handler throws                -> logs date, error type, request id only; 500 {"error":"internal_error","requestId"}
//   Use it for any protected path, e.g. in app/api/auth/password/route.ts:
//     const handler = protectedRoute(async ({ user, request }) => { ... });
//     export async function POST(req: Request, ctx: RouteCtx) { return handler(req, ctx); }
//   Tests pass `deps` (fake session reader / enrollment check / clock / log sink).
import { formatErrorLog } from "@app/core";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { recordAccess, stdoutAccessSink } from "./accessLog";
import { loadConfig } from "./config";
import { createUserDataClient } from "./userDataClient";

export type AuthedUser = { id: string; jwt: string };

export type ProtectedContext = {
  request: Request;
  user: AuthedUser;
  requestId: string;
  params: Record<string, string>;
  logError: (errorType: string, context?: Record<string, unknown>) => void;
};

/** Next.js route context. `params` is a Promise in Next 15+. */
export type RouteCtx = { params?: Promise<Record<string, string>> | Record<string, string> };

export type ProtectedDeps = {
  /** Reads the session from the request cookies; `fresh` asks for a new JWT (retry after expiry). Null = no session. */
  getSession: (request: Request, fresh: boolean) => Promise<AuthedUser | null>;
  /** True when the user's `user_security` row is readable (RLS) and enrolled. Throws `JwtExpiredError` on an expired JWT. */
  isEnrolled: (user: AuthedUser) => Promise<boolean>;
  now: () => Date;
  newRequestId: () => string;
  /** Receives one formatted JSON line. */
  log: (line: string) => void;
  /** Receives one access-log line per request (time, method, path, status, request id). Omitted = no access log. */
  accessLog?: (line: string) => void;
};

export class JwtExpiredError extends Error {
  constructor() {
    super("jwt expired");
    this.name = "JwtExpiredError";
  }
}

export function json(body: unknown, status: number, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

export function defaultProtectedDeps(): ProtectedDeps {
  return {
    async getSession(request, _fresh) {
      // createServerAuth mints the JWT with GET /auth/token on every read, so a new instance is a fresh JWT.
      const config = loadConfig();
      const auth = createServerAuth({
        baseUrl: `${config.backendUrl.replace(/\/$/, "")}/auth`,
        publishableKey: config.backendPublishableKey,
        cookies: request,
      });
      const { data, error } = await auth.getSession();
      if (error || !data.session) return null;
      return { id: data.session.user.id, jwt: data.session.access_token };
    },
    async isEnrolled(user) {
      const config = loadConfig();
      const client = createUserDataClient(config.backendUrl, config.backendPublishableKey, user.jwt);
      const { data, error } = await client
        .from("user_security")
        .select("second_step_enrolled")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) {
        const e = error as { status?: number; code?: string };
        if (e.status === 401 || e.code === "PGRST301") throw new JwtExpiredError();
        throw new Error("user_security read failed");
      }
      // RLS returns no row for an unfinished second step.
      return (data as { second_step_enrolled?: boolean } | null)?.second_step_enrolled === true;
    },
    now: () => new Date(),
    newRequestId: () => crypto.randomUUID(),
    log: (line) => console.error(line),
    accessLog: stdoutAccessSink,
  };
}

export function protectedRoute(
  handler: (ctx: ProtectedContext) => Promise<Response>,
  deps: ProtectedDeps = defaultProtectedDeps(),
): (request: Request, routeCtx?: RouteCtx) => Promise<Response> {
  return async (request, routeCtx) => {
    const requestId = deps.newRequestId();
    const response = await run(request, routeCtx, requestId);
    recordAccess(deps.accessLog, { now: deps.now(), request, status: response.status, requestId });
    return response;
  };

  async function run(request: Request, routeCtx: RouteCtx | undefined, requestId: string): Promise<Response> {
    const logError = (errorType: string, context?: Record<string, unknown>): void => {
      deps.log(formatErrorLog({ occurredAt: deps.now().toISOString(), errorType, requestId, context }));
    };
    try {
      let user = await deps.getSession(request, false);
      if (!user) return json({ error: "unauthorized" }, 401);

      let enrolled: boolean;
      try {
        enrolled = await deps.isEnrolled(user);
      } catch (e) {
        if (!(e instanceof JwtExpiredError)) throw e;
        // JWT expired: get a new one from GET /auth/token and retry once.
        user = await deps.getSession(request, true);
        if (!user) return json({ error: "unauthorized" }, 401);
        try {
          enrolled = await deps.isEnrolled(user);
        } catch (e2) {
          if (e2 instanceof JwtExpiredError) return json({ error: "unauthorized" }, 401);
          throw e2;
        }
      }
      if (!enrolled) return json({ error: "second_step_required" }, 401);

      const params = ((await routeCtx?.params) ?? {}) as Record<string, string>;
      return await handler({ request, user, requestId, params, logError });
    } catch (e) {
      // Only the error type is logged: messages may carry user text or secrets.
      logError(e instanceof Error ? e.name : "UnknownError");
      return json({ error: "internal_error", requestId }, 500);
    }
  }
}
