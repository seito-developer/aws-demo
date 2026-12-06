import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const redirect = vi.fn((to: string) => {
  throw new Error(`REDIRECT:${to}`);
});
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
// Signed in and enrolled: the normal /login visit would go to /chat.
const decideLoginRoute = vi.fn(async () => ({ kind: "redirect", to: "/chat" }));
vi.mock("../../app/(public)/login/authState", () => ({ decideLoginRoute: () => decideLoginRoute() }));

const { default: LoginPage } = await import("../../app/(public)/login/page");

describe("/login page", () => {
  beforeEach(() => {
    redirect.mockClear();
    decideLoginRoute.mockClear();
  });
  it("?reset=1 renders the sign-in form and does not redirect to /chat", async () => {
    const el = await LoginPage({ searchParams: Promise.resolve({ reset: "1" }) });
    const html = renderToString(h("div", null, el));
    expect(redirect).not.toHaveBeenCalled();
    expect(html).toMatch(/type="password"/);
  });
  it("without reset, a signed-in user is redirected to /chat", async () => {
    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/chat");
  });
});
