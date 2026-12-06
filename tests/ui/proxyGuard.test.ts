import { decideRoute } from "@app/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { guard } from "../../lib/proxyGuard";

const session = [{ name: "better-auth.session_token", value: "abc" }];

describe("proxy guard (task 10.1)", () => {
  it("anonymous: only /login renders, everything else goes to /login (including /)", () => {
    expect(guard({ pathname: "/login", search: "", cookies: [] })).toEqual({ action: "next", clearCookies: [] });
    for (const p of ["/", "/chat", "/chat/abc", "/conversations", "/settings", "/loginx", "/login/"]) {
      expect(guard({ pathname: p, search: "", cookies: [] })).toEqual({ action: "redirect", to: "/login" });
    }
  });

  it("signed in: /login and / go to /chat, other pages render", () => {
    expect(guard({ pathname: "/login", search: "?verified=1", cookies: session })).toEqual({ action: "redirect", to: "/chat" });
    expect(guard({ pathname: "/", search: "", cookies: session })).toEqual({ action: "redirect", to: "/chat" });
    expect(guard({ pathname: "/chat", search: "", cookies: session })).toEqual({ action: "next", clearCookies: [] });
  });

  it("an empty session cookie or a cookie with another name is anonymous", () => {
    expect(guard({ pathname: "/chat", search: "", cookies: [{ name: "x.session_token", value: "" }] }).action).toBe("redirect");
    expect(guard({ pathname: "/chat", search: "", cookies: [{ name: "ticket", value: "t" }] }).action).toBe("redirect");
  });

  it("/login?reset=1 renders and clears the session cookies (no redirect loop)", () => {
    expect(guard({ pathname: "/login", search: "?reset=1", cookies: session })).toEqual({
      action: "next",
      clearCookies: ["better-auth.session_token"],
    });
  });

  // Feature: ai-chatbot, Property 18: ルートガード
  it("Property 18: guard follows decideRoute for any path and cookie state", () => {
    const path = fc.oneof(
      fc.string({ maxLength: 20 }).map((s) => `/${s}`),
      fc.constantFrom("/", "/login", "/login/", "/login?x=1", "/loginx", "/chat", "/conversations", "/settings"),
    );
    fc.assert(
      fc.property(path, fc.boolean(), (pathname, signedIn) => {
        const r = guard({ pathname, search: "", cookies: signedIn ? session : [] });
        const d = decideRoute(pathname, signedIn ? "authenticated" : "anonymous");
        if (d.kind === "redirect") expect(r).toEqual({ action: "redirect", to: d.to });
        else expect(r.action).toBe("next");
        if (!signedIn && r.action === "next") expect(pathname.split(/[?#]/, 1)[0]).toBe("/login");
      }),
      { numRuns: 200 },
    );
  });
});
