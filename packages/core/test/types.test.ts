import { describe, expect, it } from "vitest";
import type { Conversation } from "../src/index";

describe("types", () => {
  it("accepts a Conversation shape", () => {
    const c: Conversation = {
      id: "c1",
      ownerId: "u1",
      title: "t",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      messages: [{ id: "m1", role: "user", content: "hi", createdAt: "2026-01-01T00:00:00Z" }],
    };
    expect(c.messages[0].role).toBe("user");
  });
});
