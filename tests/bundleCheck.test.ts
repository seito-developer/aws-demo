// Task 11.4. The scanner logic is tested on fixtures; the real .next output is checked only when a build exists.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { badPublicNames, checkBundle, scanClientJs } from "../scripts/check-bundle.mjs";

describe("scanClientJs", () => {
  it("accepts ordinary client code", () => {
    expect(scanClientJs("a.js", 'fetch("/api/auth/sign-in",{method:"POST"})')).toEqual([]);
  });
  it("flags an OpenAI-key-like string, the seal key name and a secret value", () => {
    expect(scanClientJs("a.js", 'x="sk-proj-abcdefghijklmnopqrstuvwx"')).toHaveLength(1);
    expect(scanClientJs("a.js", 'x="TICKET_SEAL_KEY"')).toHaveLength(1);
    expect(scanClientJs("a.js", 'x="c2VjcmV0dmFsdWU="', ["c2VjcmV0dmFsdWU="])).toHaveLength(1);
  });
  it("flags a direct /auth call but not /api/auth", () => {
    expect(scanClientJs("a.js", 'fetch("/auth/token")')).toHaveLength(1);
    expect(scanClientJs("a.js", "fetch(`/auth/sign-in`)")).toHaveLength(1);
    expect(scanClientJs("a.js", 'fetch("/api/auth/token")')).toEqual([]);
  });
});

describe("badPublicNames", () => {
  it("flags NEXT_PUBLIC_* names with OPENAI or SEAL only", () => {
    expect(badPublicNames(["NEXT_PUBLIC_OPENAI_KEY", "NEXT_PUBLIC_SEAL", "NEXT_PUBLIC_APP_NAME", "OPENAI_API_KEY"])).toEqual([
      "NEXT_PUBLIC_OPENAI_KEY",
      "NEXT_PUBLIC_SEAL",
    ]);
  });
});

describe("real build output", () => {
  const built = existsSync(".next/static");
  it.skipIf(!built)("client JS in .next/static has no secrets", () => {
    expect(checkBundle(process.cwd()).problems).toEqual([]);
  });
  if (!built) console.warn("bundleCheck: .next/static missing, real-build check skipped. Run `pnpm next build` first.");
});
