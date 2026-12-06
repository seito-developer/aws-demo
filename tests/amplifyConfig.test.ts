import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_OPENAI_MODEL, loadConfig } from "../lib/config";

const root = join(__dirname, "..");

// amplify.jsonc allows // and /* */ comments. Strip them outside strings.
function parseJsonc(text: string): any {
  let out = "";
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (c === "\\") out += text[++i];
      else if (c === '"') inStr = false;
    } else if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out);
}

const auth = parseJsonc(readFileSync(join(root, "amplify.jsonc"), "utf8")).backend.auth;

describe("amplify.jsonc backend.auth", () => {
  it("requires verified email and password sign-in", () => {
    expect(auth.emailAndPassword.enabled).toBe(true);
    expect(auth.emailAndPassword.requireEmailVerification).toBe(true);
    expect(auth.emailVerification.expiresIn).toBe(600);
  });

  it("enables two-step verification with email codes, no passwordless plugins", () => {
    expect(auth.plugins.twoFactor.enabled).toBe(true);
    expect(auth.plugins.twoFactor.otp.enabled).toBe(true);
    for (const name of ["magicLink", "emailOtp"]) {
      expect(auth.plugins[name]?.enabled).not.toBe(true);
    }
  });

  it("sets session lifetime and no wildcard origin", () => {
    expect(auth.session.expiresIn).toBe(86400);
    expect(auth.session.updateAge).toBeGreaterThanOrEqual(auth.session.expiresIn);
    expect(auth.trustedOrigins ?? []).not.toContain("*");
  });

  it("uses pnpm and the Next.js output directory", () => {
    const deploy = parseJsonc(readFileSync(join(root, "amplify.jsonc"), "utf8")).deploy;
    expect(deploy.install).toMatch(/^pnpm /);
    expect(deploy.build).not.toMatch(/npm run|npm install/);
    expect(deploy.output_directory).toBe(".amplify");
  });

  it("has no Lambda@Edge, StackSets or cross-Region features in config files", () => {
    const files = [
      "amplify.jsonc",
      ...readdirSync(join(root, "migrations")).map((f) => join("migrations", f)),
    ];
    for (const f of files) {
      if (!statSync(join(root, f)).isFile()) continue;
      expect(readFileSync(join(root, f), "utf8")).not.toMatch(
        /lambda@edge|stackset|cross-?region|multi-?region/i,
      );
    }
  });
});

describe("lib/config loadConfig", () => {
  const env = {
    OPENAI_API_KEY: "k",
    TICKET_SEAL_KEY: "s",
    AMPLIFY_BACKEND_URL: "http://localhost",
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: "p",
  };
  it("applies defaults and overrides", () => {
    expect(loadConfig(env).openaiModel).toBe(DEFAULT_OPENAI_MODEL);
    expect(loadConfig({ ...env, OPENAI_MODEL: "x" }).openaiModel).toBe("x");
    expect(loadConfig({ ...env, SYSTEM_PROMPT: "hi" }).systemPrompt).toBe("hi");
  });
  it("throws when a required value is missing", () => {
    expect(() => loadConfig({ ...env, OPENAI_API_KEY: "" })).toThrow(/OPENAI_API_KEY/);
  });
});
