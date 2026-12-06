import { describe, expect, it } from "vitest";
import { appRedirectTarget, resolveAuthState, type AppAuthDeps } from "../../lib/appAuth";
import { JwtExpiredError } from "../../lib/protectedRoute";

const request = new Request("http://localhost/");
const user = { id: "u", jwt: "j" };

function deps(over: Partial<AppAuthDeps>): AppAuthDeps {
  return { getSession: async () => user, isEnrolled: async () => true, ...over };
}

describe("(app) layout auth (task 10.3)", () => {
  it("authenticated only with a session and a finished second step", async () => {
    expect(await resolveAuthState(request, deps({}))).toBe("authenticated");
    expect(await resolveAuthState(request, deps({ getSession: async () => null }))).toBe("anonymous");
    expect(await resolveAuthState(request, deps({ isEnrolled: async () => false }))).toBe("anonymous");
  });

  it("retries once with a fresh session when the JWT expired", async () => {
    let calls = 0;
    const fresh: boolean[] = [];
    const d = deps({
      getSession: async (_r, f) => (fresh.push(f), user),
      isEnrolled: async () => {
        if (++calls === 1) throw new JwtExpiredError();
        return true;
      },
    });
    expect(await resolveAuthState(request, d)).toBe("authenticated");
    expect(fresh).toEqual([false, true]);
  });

  it("is anonymous when the JWT is still expired after the retry", async () => {
    const d = deps({ isEnrolled: async () => Promise.reject(new JwtExpiredError()) });
    expect(await resolveAuthState(request, d)).toBe("anonymous");
  });

  it("other errors are not hidden", async () => {
    await expect(resolveAuthState(request, deps({ isEnrolled: async () => Promise.reject(new Error("db")) }))).rejects.toThrow("db");
  });

  it("redirects anonymous to /login?reset=1 and renders authenticated", () => {
    expect(appRedirectTarget("anonymous")).toBe("/login?reset=1");
    expect(appRedirectTarget("authenticated")).toBeNull();
  });
});
