import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createServerAdmin } from "../../lib/serverAdmin";

describe("createServerAdmin", () => {
  it("builds a client without resolving AWS credentials", () => {
    let called = false;
    const admin = createServerAdmin("https://backend.example.com", {
      awsCredentialsProvider: async () => {
        called = true;
        return { accessKeyId: "x", secretAccessKey: "y" };
      },
    });
    expect(typeof admin.from).toBe("function");
    expect(called).toBe(false);
  });

  // Calling createServerAdmin() and createServerAuth() (user session, publishable key) is fine; only SigV4 signing is restricted.
  it("is the only lib file that builds a service_role client", () => {
    const dir = new URL("../../lib/", import.meta.url);
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith(".ts") && f !== "serverAdmin.ts")
      .filter((f) => /awsCredentialsProvider|defaultChainCredentialsProvider/.test(readFileSync(new URL(f, dir), "utf8")));
    expect(offenders).toEqual([]);
  });
});
