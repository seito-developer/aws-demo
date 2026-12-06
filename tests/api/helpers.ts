import type { ChatApiDeps } from "../../lib/chatApi";
import { InMemoryConversationRepository } from "../../lib/conversationRepository";
import type { LlmClient } from "../../lib/llmClient";
import type { ProtectedDeps, AuthedUser } from "../../lib/protectedRoute";

export type Sse = { event: string; data: any };

export function parseSse(text: string): Sse[] {
  return text
    .split("\n\n")
    .filter((b) => b.trim() !== "")
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? "";
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "null");
      return { event, data };
    });
}

/** Users by session cookie value: `cookie: s=<name>`. */
export function fakeAuth(users: Record<string, { enrolled: boolean }>, logs: string[] = []): ProtectedDeps {
  const sessionOf = (request: Request): AuthedUser | null => {
    const name = /(?:^|;\s*)s=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
    return name && name in users ? { id: name, jwt: `jwt-${name}` } : null;
  };
  return {
    getSession: async (request) => sessionOf(request),
    isEnrolled: async (user) => users[user.id]?.enrolled === true,
    now: () => new Date(),
    newRequestId: () => "req-1",
    log: (l) => logs.push(l),
  };
}

export function req(url: string, init: RequestInit & { as?: string } = {}): Request {
  const { as, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (as) headers.set("cookie", `s=${as}`);
  return new Request(`http://localhost${url}`, { ...rest, headers });
}

export function makeDeps(over: Partial<ChatApiDeps> & { llm: LlmClient }, users: Record<string, { enrolled: boolean }> = { alice: { enrolled: true }, bob: { enrolled: true } }) {
  const repo = new InMemoryConversationRepository();
  let n = 0;
  const logs: string[] = [];
  const deps: ChatApiDeps = {
    auth: fakeAuth(users, logs),
    repositoryFor: () => repo,
    rateLimit: { consume: async () => ({ allowed: true }) },
    systemPrompt: "SYS",
    nowMs: () => Date.now(),
    newId: () => `id-${++n}`,
    ...over,
  };
  return { deps, repo, logs };
}
