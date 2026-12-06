// Static check for Requirement 7.1 (no horizontal scroll at 360px and 1920px) and the "only /api/*" rule.
// No browser ran: this checks the class/CSS choices, not rendered pixels.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as styles from "../../components/auth/styles";

const root = join(__dirname, "..", "..");
const sources = (dir: string): string[] =>
  readdirSync(join(root, dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(root, dir, f), "utf8"));

describe("layout styles (7.1)", () => {
  const all = Object.entries(styles) as [string, Record<string, unknown>][];
  it("no fixed width wider than 320px and no min-width above 0", () => {
    for (const [name, s] of all) {
      if (typeof s.width === "number") expect(s.width, name).toBeLessThanOrEqual(320);
      if (s.minWidth !== undefined) expect(s.minWidth, name).toBe(0);
    }
  });
  it("page column is fluid: width 100%, max-width, border-box, wraps long text", () => {
    expect(styles.page).toMatchObject({ width: "100%", boxSizing: "border-box", overflowWrap: "anywhere" });
    expect(typeof styles.page.maxWidth).toBe("number");
  });
  it("inputs fill the column and cannot exceed it", () => {
    expect(styles.input).toMatchObject({ width: "100%", maxWidth: "100%", boxSizing: "border-box" });
  });
  it("button rows wrap", () => {
    expect(styles.row).toMatchObject({ flexWrap: "wrap" });
  });
  it("components set no inline width in px and no overflow-x", () => {
    for (const src of [...sources("components/auth"), ...sources("components/settings")]) {
      expect(src).not.toMatch(/\bwidth:\s*\d{3,}/);
      expect(src).not.toMatch(/overflowX|overflow-x/);
    }
  });
});

describe("browser code calls only this app's /api/* routes", () => {
  it("every fetch path is /api/auth/...; no backend /auth call", () => {
    const code = [...sources("components/auth"), ...sources("components/settings"), readFileSync(join(root, "lib/authApi.ts"), "utf8")].join("\n");
    expect(code).not.toMatch(/@aws-amplifygen3|backendUrl|publishableKey/);
    expect(code).not.toMatch(/fetch\(\s*["'`](?!\/api\/)/);
    expect(code).toContain("/api/auth/");
  });
  it("no raw HTML injection", () => {
    const code = [...sources("components/auth"), ...sources("components/settings")].join("\n");
    expect(code).not.toContain("dangerouslySetInnerHTML");
  });
});
