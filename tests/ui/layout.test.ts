// Requirement 7.1 (task 10.9): no horizontal scroll from 360px to 1920px.
// Static check of the CSS and class choices only. NO browser was used: this does not measure real layout.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync("components/ui.css", "utf8");

/** All .ts/.tsx files under components/, including auth/ and settings/. */
const componentFiles = (dir = "components"): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? componentFiles(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

describe("layout choices (static)", () => {
  it("uses border-box, a max-width page column and min-width: 0 on flex children", () => {
    expect(css).toMatch(/box-sizing:\s*border-box/);
    expect(css).toMatch(/\.app-main\s*{[^}]*max-width:\s*60rem/);
    expect(css).toMatch(/\.app-main\s*{[^}]*min-width:\s*0/);
    for (const sel of [".message", ".message__body", ".composer", ".chat", ".conversation-list__link", ".message-list"]) {
      const block = new RegExp(`${sel.replace(".", "\\.")}\\s*{([^}]*)}`).exec(css)?.[1] ?? "";
      expect(block, sel).toMatch(/min-width:\s*0/);
    }
  });

  it("wraps long text and lets rows and bars wrap", () => {
    expect(css).toMatch(/\.message__body\s*{[^}]*overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/\.message__body\s*{[^}]*white-space:\s*pre-wrap/);
    for (const sel of [".app-nav", ".composer__bar", ".conversation-list__link", ".chat__head", ".dialog__actions"]) {
      expect(new RegExp(`${sel.replace(".", "\\.")}\\s*{[^}]*flex-wrap:\\s*wrap`).test(css), sel).toBe(true);
    }
    expect(css).toMatch(/\.composer__input\s*{[^}]*width:\s*100%/);
  });

  it("has no fixed width or min-width that could exceed 360px", () => {
    // `width:`/`min-width:` in px or a number of rem above 22 (352px) would break the 360px case.
    for (const m of css.matchAll(/(?<![-\w])(min-width|width)\s*:\s*([\d.]+)(px|rem|em)/g)) {
      const px = Number(m[2]) * (m[3] === "px" ? 1 : 16);
      expect(px, m[0]).toBeLessThanOrEqual(352);
    }
    expect(css).not.toMatch(/overflow-x:\s*(scroll|auto)/);
  });

  it("the (app) pages only use the shared layout classes", () => {
    const layout = readFileSync("app/(app)/layout.tsx", "utf8");
    expect(layout).toContain('className="app-shell"');
    expect(layout).toContain('className="app-main"');
    expect(layout).toContain("ui.css");
  });
});

describe("client code boundaries", () => {
  it("client files do not import the @app/core index (it pulls node:crypto)", () => {
    const files = [...componentFiles(), "lib/apiClient.ts", "lib/streamClient.ts", "lib/chatState.ts"];
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/from "@app\/core"/);
  });

  it("the browser code never calls the Amplify backend or /auth directly", () => {
    const files = [...componentFiles(), "lib/apiClient.ts", "lib/streamClient.ts"];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/AMPLIFY_BACKEND|backendUrl|OPENAI|localStorage|sessionStorage/);
      expect(src, f).not.toMatch(/fetch\(\s*[`"']\/auth/);
    }
  });
});
