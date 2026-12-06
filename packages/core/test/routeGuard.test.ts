import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { decideRoute } from "../src/routeGuard";

const pathname = fc.oneof(
  fc.string().map((s) => `/${s}`),
  fc.constantFrom("/", "/login", "/login/", "/login?verified=1", "/loginx", "/login/x", "/Login", "/chat", "/settings", "/chat/", "/a/login"),
  fc.tuple(fc.string(), fc.string()).map(([a, b]) => `/${a}?${b}`),
);
const base = (p: string): string => p.split(/[?#]/, 1)[0];

describe("decideRoute", () => {
  // Feature: ai-chatbot, Property 18: ルートガード
  it("Property 18", () => {
    fc.assert(
      fc.property(pathname, fc.constantFrom("anonymous", "authenticated" as const), (p, auth) => {
        const r = decideRoute(p, auth);
        const isLogin = base(p) === "/login";
        if (auth === "anonymous") {
          return isLogin ? r.kind === "render" : r.kind === "redirect" && r.to === "/login";
        }
        if (isLogin || base(p) === "/") return r.kind === "redirect" && r.to === "/chat";
        return r.kind === "render";
      }),
      { numRuns: 300 },
    );
  });
  it("examples", () => {
    expect(decideRoute("/", "anonymous")).toEqual({ kind: "redirect", to: "/login" });
    expect(decideRoute("/", "authenticated")).toEqual({ kind: "redirect", to: "/chat" });
    expect(decideRoute("/login/", "anonymous")).toEqual({ kind: "redirect", to: "/login" });
  });
});
