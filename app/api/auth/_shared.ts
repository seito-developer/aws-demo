// Server-side only. Shared pieces of the /api/auth/* routes: dependencies, JSON helpers, logging.
// Never log passwords, codes, tickets, cookies or tokens. Log only through `logError`.
import { formatErrorLog } from "@app/core";
import { recordAccess, stdoutAccessSink } from "../../../lib/accessLog";
import { createAuthBackendClient, type AuthBackendClient } from "../../../lib/authBackendClient";
import { ticketKeyFromSecret } from "../../../lib/authCookies";
import { loadConfig } from "../../../lib/config";
import { createLoginAttemptRepository, hashEmail, type LoginAttemptRepository } from "../../../lib/loginAttemptRepository";
import { createServerAdmin } from "../../../lib/serverAdmin";
import { createUserSecurityRepository, type UserSecurityRepository } from "../../../lib/userSecurityRepository";

/** Last code-send time by email hash. The ticket carries only the hash, so this store works on the hash. */
export type SendLog = {
  getLastSentAtByHash(emailHash: string): Promise<number | undefined>;
  markSentByHash(emailHash: string, nowMs: number): Promise<void>;
};

export type AuthRouteDeps = {
  client: AuthBackendClient;
  loginAttempts: Pick<LoginAttemptRepository, "isLocked" | "record">;
  sends: SendLog;
  security: Pick<UserSecurityRepository, "markEnrolled">;
  ticketKey: Uint8Array;
  /** Session cookie gets `Secure` when true (deployed). */
  secure: boolean;
  now: () => number;
  randomIv?: () => Uint8Array;
  log: (line: string) => void;
  requestId: () => string;
  /** Receives one access-log line per request (time, method, path, status, request id). Omitted = no access log. */
  accessLog?: (line: string) => void;
};

export function json(body: unknown, status = 200, setCookies: string[] = [], extraHeaders: Record<string, string> = {}): Response {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store", ...extraHeaders });
  for (const c of setCookies) headers.append("set-cookie", c);
  return new Response(JSON.stringify(body), { status, headers });
}

export function errorJson(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
  setCookies: string[] = [],
  retryAfterSeconds?: number,
): Response {
  return json(
    { error: { code, message }, ...extra, ...(retryAfterSeconds !== undefined ? { retryAfter: retryAfterSeconds } : {}) },
    status,
    setCookies,
    retryAfterSeconds !== undefined ? { "retry-after": String(retryAfterSeconds) } : {},
  );
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await request.json();
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export function str(body: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = body?.[key];
  return typeof v === "string" ? v : undefined;
}

/** Logs the error type and the platform status only. */
export function logError(deps: AuthRouteDeps, errorType: string, context: Record<string, unknown> = {}): void {
  deps.log(formatErrorLog({ occurredAt: new Date(deps.now()).toISOString(), errorType, requestId: deps.requestId(), context }));
}

export const RATE_LIMITED_MESSAGE = "リクエストが多すぎます。しばらく待ってからやり直してください。";
export const BACKEND_ERROR_MESSAGE = "処理できませんでした。時間をおいてやり直してください。";
export const RESTART_MESSAGE = "サインインの途中状態が失効しました。サインインの最初からやり直してください。";
export const BAD_REQUEST_MESSAGE = "入力内容を確認してください。";

let cached: AuthRouteDeps | undefined;

/** Real dependencies, built once on first use (needs the server environment variables). */
export function getAuthRouteDeps(): AuthRouteDeps {
  if (cached) return cached;
  const config = loadConfig();
  const admin = createServerAdmin(config.backendUrl);
  const sends: SendLog = {
    async getLastSentAtByHash(emailHash) {
      const { data, error } = await admin.from("second_step_sends").select("last_sent_at").eq("email_hash", emailHash).maybeSingle();
      if (error) throw new Error(`second_step_sends read failed: ${error.message}`);
      return data ? Number((data as { last_sent_at: number }).last_sent_at) : undefined;
    },
    async markSentByHash(emailHash, nowMs) {
      const { error } = await admin.from("second_step_sends").upsert({ email_hash: emailHash, last_sent_at: nowMs }, { onConflict: "email_hash" });
      if (error) throw new Error(`second_step_sends upsert failed: ${error.message}`);
    },
  };
  cached = {
    client: createAuthBackendClient({ backendUrl: config.backendUrl, publishableKey: config.backendPublishableKey }),
    loginAttempts: createLoginAttemptRepository(admin),
    sends,
    security: createUserSecurityRepository(admin),
    ticketKey: ticketKeyFromSecret(config.ticketSealKey),
    secure: process.env.NODE_ENV === "production",
    now: () => Date.now(),
    log: (line) => console.error(line),
    requestId: () => crypto.randomUUID(),
    accessLog: stdoutAccessSink,
  };
  return cached;
}

export { hashEmail };

/**
 * Route adapter: builds the real deps and turns an unexpected exception into a 500 with a log line that has no values in it.
 * Writes one access-log line per request. The request id is fixed per request, so error logs and the access line share it.
 */
export function route(
  handler: (request: Request, deps: AuthRouteDeps) => Promise<Response>,
  getDeps: () => AuthRouteDeps = getAuthRouteDeps,
): (request: Request) => Promise<Response> {
  return async (request) => {
    let deps: AuthRouteDeps | undefined;
    let response: Response;
    const requestId = crypto.randomUUID();
    try {
      deps = { ...getDeps(), requestId: () => requestId };
      response = await handler(request, deps);
    } catch (e) {
      const errorType = e instanceof Error ? e.name : "unknown";
      if (deps) logError(deps, `unexpected:${errorType}`);
      else console.error(formatErrorLog({ occurredAt: new Date().toISOString(), errorType: `unexpected:${errorType}`, requestId }));
      response = errorJson(500, "internal_error", BACKEND_ERROR_MESSAGE);
    }
    recordAccess(deps ? deps.accessLog : stdoutAccessSink, { now: new Date(deps ? deps.now() : Date.now()), request, status: response.status, requestId });
    return response;
  };
}
