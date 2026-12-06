import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { securityHeaders } from "../../lib/securityHeaders";

async function applied(): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const rule = rules.find((r) => r.source === "/:path*");
  expect(rule, "a rule for every path").toBeDefined();
  return Object.fromEntries((rule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value]));
}

describe("security headers (task 11.3, Requirement 6.3)", () => {
  it("next.config sets CSP, HSTS, frame and nosniff headers on every path", async () => {
    const h = await applied();
    expect(h["content-security-policy"]).toBeDefined();
    expect(h["strict-transport-security"]).toMatch(/max-age=\d{7,}/);
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
  });

  for (const dev of [false, true]) {
    it(`CSP connect-src is 'self' only and frames are denied (dev=${dev})`, () => {
      const csp = securityHeaders(dev).find((h) => h.key === "Content-Security-Policy")?.value ?? "";
      const dirs = Object.fromEntries(csp.split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
      expect(dirs["connect-src"]).toEqual(["'self'"]);
      expect(dirs["frame-ancestors"]).toEqual(["'none'"]);
      expect(dirs["default-src"]).toEqual(["'self'"]);
      expect(dirs["object-src"]).toEqual(["'none'"]);
      expect(csp).not.toMatch(/https?:|\*/); // no external origin, no wildcard
      expect(csp.includes("'unsafe-eval'")).toBe(dev);
    });
  }
});
