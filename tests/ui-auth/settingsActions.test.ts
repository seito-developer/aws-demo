import { describe, expect, it } from "vitest";
import { PASSWORD_CHANGED, submitPasswordChange, submitSignOut } from "../../components/settings/settingsActions";
import { fakeApi, res } from "./helpers";

describe("password change (10.3, 10.4, 10.5)", () => {
  it("success", async () => {
    const api = fakeApi({ changePassword: res(200, { ok: true, message: "x" }) });
    expect(await submitPasswordChange(api, "old-pw", "new-password-1")).toEqual({ kind: "success", text: PASSWORD_CHANGED });
    expect(api.calls[0]).toEqual({ method: "changePassword", args: ["old-pw", "new-password-1"] });
  });
  it("new password under 8 characters: shown, API not called", async () => {
    const api = fakeApi();
    const n = await submitPasswordChange(api, "old-pw", "short");
    expect(n.text).toContain("8文字以上");
    expect(api.calls).toEqual([]);
  });
  it("empty current password: asked, API not called", async () => {
    const api = fakeApi();
    expect((await submitPasswordChange(api, "", "new-password-1")).text).toContain("現在のパスワード");
    expect(api.calls).toEqual([]);
  });
  it("wrong current password shows that text", async () => {
    const n = await submitPasswordChange(fakeApi({ changePassword: res(400, { error: { code: "current_password_incorrect", message: "現在のパスワードが正しくありません。パスワードは変更されていません。" } }) }), "x", "new-password-1");
    expect(n).toEqual({ kind: "error", text: "現在のパスワードが正しくありません。パスワードは変更されていません。" });
  });
  it("no notice ever contains the typed passwords", async () => {
    const outs = [
      await submitPasswordChange(fakeApi({ changePassword: res(502, { error: { code: "backend_error", message: "m" } }) }), "old-secret", "new-secret-12"),
      await submitPasswordChange(fakeApi({ changePassword: res(401, { error: "unauthorized" }) }), "old-secret", "new-secret-12"),
      await submitPasswordChange(fakeApi({ changePassword: res(0) }), "old-secret", "new-secret-12"),
    ];
    for (const o of outs) expect(JSON.stringify(o)).not.toMatch(/old-secret|new-secret/);
  });
});

describe("sign-out (8.19, 10.2)", () => {
  it("leaves on 200, and also on a server failure (cookies are cleared anyway)", async () => {
    expect((await submitSignOut(fakeApi({ signOut: res(200, { ok: true }) }))).ok).toBe(true);
    expect((await submitSignOut(fakeApi({ signOut: res(502, {}) }))).ok).toBe(true);
  });
  it("stays when the server is unreachable", async () => {
    const r = await submitSignOut(fakeApi({ signOut: res(0) }));
    expect(r.ok).toBe(false);
    expect(r.notice?.kind).toBe("error");
  });
});
