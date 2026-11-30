import { describe, expect, it } from "vitest";
import { SERVER_NAME } from "./version.js";

describe("scaffold", () => {
  it("exposes the server name", () => {
    expect(SERVER_NAME).toBe("obsidian-brain-mcp");
  });
});
