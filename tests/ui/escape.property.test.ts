import fc from "fast-check";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageList } from "../../components/MessageList";

const unescape = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

const htmlPieces = fc.constantFrom(
  "<script>alert(1)</script>",
  '<img src=x onerror="alert(1)">',
  '" onmouseover="x',
  "</div><div>",
  "<a href='javascript:0'>x</a>",
  "&lt;b&gt;",
  "日本語 🙂 　",
  "a\nb",
);

describe("Property 12 (task 10.8)", () => {
  // Feature: ai-chatbot, Property 12: HTML のエスケープ
  it("message text is shown as text: no tag or attribute is created from it", () => {
    const text = fc.oneof(fc.string({ maxLength: 40 }), fc.array(htmlPieces, { minLength: 1, maxLength: 4 }).map((a) => a.join("")));
    fc.assert(
      fc.property(text, fc.constantFrom("user", "assistant"), (content, role) => {
        fc.pre(content !== "");
        const html = renderToString(
          createElement(MessageList, {
            messages: [{ id: "m", role: role as "user" | "assistant", content, createdAt: "2026-01-01T00:00:00Z" }],
            sending: false,
          }),
        );
        const body = /<div class="message__body">([\s\S]*?)<\/div>/.exec(html)?.[1];
        expect(body).toBeDefined();
        expect(body).not.toMatch(/[<>]/); // nothing from the text became markup
        expect(unescape(body ?? "")).toBe(content); // and it reads back as the original text
        // The only <script> or <img> allowed would come from the template itself: there are none.
        expect(html).not.toMatch(/<(script|img|iframe)/i);
      }),
      { numRuns: 200 },
    );
  });

  it("no source file inserts raw HTML", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const files = [
      ...readdirSync("components").filter((f) => f.endsWith(".tsx")).map((f) => `components/${f}`),
      "app/(app)/layout.tsx",
      "app/(app)/chat/page.tsx",
      "app/(app)/chat/[conversationId]/page.tsx",
      "app/(app)/conversations/page.tsx",
    ];
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
});
