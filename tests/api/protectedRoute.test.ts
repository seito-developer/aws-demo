import { describe, expect, it } from "vitest";
import { JwtExpiredError, protectedRoute, type AuthedUser } from "../../lib/protectedRoute";
import { fakeAuth, req } from "./helpers";

const ok = async () => new Response("ok");

describe("protectedRoute", () => {
  it("returns 401 without a session", async () => {
    const res = await protectedRoute(ok, fakeAuth({}))(req("/x"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("returns 401 second_step_required when the second step is not done", async () => {
    const res = await protectedRoute(ok, fakeAuth({ alice: { enrolled: false } }))(req("/x", { as: "alice" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "second_step_required" });
  });

  it("passes user, params and request id to the handler", async () => {
    let seen: unknown;
    const res = await protectedRoute(async (c) => ((seen = [c.user, c.params, c.requestId]), new Response("ok")), fakeAuth({ alice: { enrolled: true } }))(
      req("/x", { as: "alice" }),
      { params: Promise.resolve({ id: "c1" }) },
    );
    expect(res.status).toBe(200);
    expect(seen).toEqual([{ id: "alice", jwt: "jwt-alice" }, { id: "c1" }, "req-1"]);
  });

  it("retries once with a fresh JWT when the JWT is expired", async () => {
    const calls: boolean[] = [];
    const base = fakeAuth({ alice: { enrolled: true } });
    let first = true;
    const deps = {
      ...base,
      getSession: async (r: Request, fresh: boolean): Promise<AuthedUser | null> => (calls.push(fresh), base.getSession(r, fresh)),
      isEnrolled: async (u: AuthedUser) => {
        if (first) {
          first = false;
          throw new JwtExpiredError();
        }
        return true;
      },
    };
    const res = await protectedRoute(ok, deps)(req("/x", { as: "alice" }));
    expect(res.status).toBe(200);
    expect(calls).toEqual([false, true]);
  });

  it("returns 401 when the JWT is still expired after one retry", async () => {
    const base = fakeAuth({ alice: { enrolled: true } });
    const deps = { ...base, isEnrolled: async (): Promise<boolean> => { throw new JwtExpiredError(); } };
    const res = await protectedRoute(ok, deps)(req("/x", { as: "alice" }));
    expect(res.status).toBe(401);
  });

  it("returns 500 and logs only time, type and request id", async () => {
    const logs: string[] = [];
    const res = await protectedRoute(async () => {
      throw new Error("secret message text password=hunter2");
    }, fakeAuth({ alice: { enrolled: true } }, logs))(req("/x", { as: "alice", headers: { cookie: "s=alice; ticket=T0P" } }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal_error", requestId: "req-1" });
    expect(logs).toHaveLength(1);
    const entry = JSON.parse(logs[0]);
    expect(Object.keys(entry).sort()).toEqual(["errorType", "occurredAt", "requestId"]);
    expect(logs[0]).not.toMatch(/hunter2|secret|T0P/);
  });
});
