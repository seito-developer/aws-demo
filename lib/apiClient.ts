// Browser-side client for /api/conversations (task 10.2).
// Client-safe: do not import "@app/core" (its index pulls node:crypto); import single core files by relative path.
// The session cookie is HttpOnly and travels with same-origin fetch; no token is read or stored here.

/** Where a 401 sends the browser. `reset=1` lets the proxy clear a stale session cookie (no redirect loop). */
export const LOGIN_RESET_PATH = "/login?reset=1";

export type ConversationSummary = { id: string; title: string; createdAt: string; updatedAt: string };
export type MessageDto = { id: string; role: "user" | "assistant"; content: string; createdAt: string };
export type ConversationDto = ConversationSummary & { messages: MessageDto[] };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`api error ${status} ${code}`);
    this.name = "ApiError";
  }
}

export class UnauthorizedError extends ApiError {
  constructor(code = "unauthorized") {
    super(401, code);
    this.name = "UnauthorizedError";
  }
}

/** Hard navigation: drops every piece of client state (Requirement 4.12). Settings' sign-out should call this too. */
export function redirectToLogin(): void {
  if (typeof window !== "undefined") window.location.assign(LOGIN_RESET_PATH);
}

export type ApiClientOptions = { fetch?: typeof fetch; onUnauthorized?: () => void };

export async function readErrorCode(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : "unknown";
  } catch {
    return "unknown";
  }
}

export function createApiClient(options: ApiClientOptions = {}) {
  const doFetch: typeof fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const onUnauthorized = options.onUnauthorized ?? redirectToLogin;

  async function call(path: string, init?: RequestInit): Promise<Response> {
    const res = await doFetch(path, { ...init, credentials: "same-origin" });
    if (res.status === 401) {
      const code = await readErrorCode(res);
      onUnauthorized();
      throw new UnauthorizedError(code);
    }
    if (!res.ok) throw new ApiError(res.status, await readErrorCode(res));
    return res;
  }

  return {
    async listConversations(): Promise<ConversationSummary[]> {
      const res = await call("/api/conversations");
      return ((await res.json()) as { conversations: ConversationSummary[] }).conversations;
    },
    async createConversation(): Promise<ConversationSummary> {
      const res = await call("/api/conversations", { method: "POST" });
      return ((await res.json()) as { conversation: ConversationSummary }).conversation;
    },
    async getConversation(id: string): Promise<ConversationDto> {
      const res = await call(`/api/conversations/${encodeURIComponent(id)}`);
      return ((await res.json()) as { conversation: ConversationDto }).conversation;
    },
    async deleteConversation(id: string): Promise<void> {
      await call(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Shared instance for components. */
export const apiClient: ApiClient = createApiClient();
