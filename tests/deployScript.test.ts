// Task 13.1. Static checks only: the script is read, never run.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const script = readFileSync("scripts/deploy-preview.sh", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
const lines = script.split("\n").filter((l) => l.trim() !== "" && !l.trim().startsWith("#"));

describe("deploy-preview.sh", () => {
  it("stops on the first failure", () => {
    expect(lines).toContain("set -euo pipefail");
  });
  it("runs build, check:migrations and check:bundle before the deploy, in order", () => {
    const at = (s: string) => lines.findIndex((l) => l.includes(s));
    const deploy = at("aws amplifygen3 deploy");
    expect(deploy).toBeGreaterThan(-1);
    for (const s of ["next build", "check:migrations", "check:bundle"]) {
      expect(at(s)).toBeGreaterThan(-1);
      expect(at(s)).toBeLessThan(deploy);
    }
    expect(at("next build")).toBeLessThan(at("check:migrations"));
    expect(at("check:migrations")).toBeLessThan(at("check:bundle"));
  });
  it("deploys only to the preview env, exactly once", () => {
    const deploys = lines.filter((l) => l.includes("amplifygen3 deploy"));
    expect(deploys).toEqual(["aws amplifygen3 deploy --env preview"]);
  });
  it("is wired as deploy:preview", () => {
    expect(pkg.scripts["deploy:preview"]).toBe("bash scripts/deploy-preview.sh");
  });
});

describe("no production deploy or destructive command in scripts", () => {
  const files = [
    ...Object.entries(pkg.scripts).map(([k, v]) => [`package.json:${k}`, v] as const),
    ...readdirSync("scripts").map((f) => [`scripts/${f}`, readFileSync(`scripts/${f}`, "utf8")] as const),
  ];
  it.each(files)("%s", (_name, body) => {
    expect(body).not.toMatch(/--allow-destroy/);
    expect(body).not.toMatch(/local\s+reset/);
    expect(body).not.toMatch(/--env[ =]+production/);
    expect(body).not.toMatch(/\b(app|env|branch|db)\s+delete\b/);
    expect(body).not.toMatch(/\brollback\b/);
  });
  it("no deploy command other than the preview script", () => {
    for (const [name, body] of files) {
      if (name === "scripts/deploy-preview.sh" || name === "scripts/deployScript.test.ts") continue;
      expect(body, name).not.toMatch(/amplifygen3\s+deploy/);
    }
  });
});
