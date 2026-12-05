import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connectClient, makeFixtureVault } from "../../test/helpers.js";

let fx: ReturnType<typeof makeFixtureVault>;
let client: Client;

beforeEach(async () => {
  fx = makeFixtureVault();
  client = await connectClient(fx.config);
});
afterEach(async () => {
  await client.close();
  fx.cleanup();
});

interface TagsResult {
  vault: string;
  total: number;
  offset: number;
  returned: number;
  next_offset?: number;
  tags: { tag: string; notes: number }[];
}

async function tags(args: Record<string, unknown> = {}) {
  const res = await client.callTool({
    name: "list_tags",
    arguments: { vault: "fixture", ...args },
  });
  return { res, data: res.structuredContent as unknown as TagsResult };
}

describe("list_tags", () => {
  it("returns tags with note counts, most used first", async () => {
    const { res, data } = await tags();
    expect(res.isError).toBeFalsy();
    expect(data.vault).toBe("fixture");
    expect(data.tags[0]).toEqual({ tag: "demo", notes: 2 });
    expect(data.returned).toBe(data.tags.length);
    expect(data.tags.some((t) => t.tag === "area/sub")).toBe(true);
  });

  it("filters by folder and min_count", async () => {
    const folder = await tags({ folder: "wiki/entities" });
    expect(folder.data.tags.map((t) => t.tag)).toEqual(["orphan", "tool"]);
    const min = await tags({ min_count: 2 });
    expect(min.data.tags).toEqual([{ tag: "demo", notes: 2 }]);
  });

  it("paginates with next_offset", async () => {
    const first = await tags({ limit: 2 });
    expect(first.data.returned).toBe(2);
    expect(first.data.next_offset).toBe(2);
    const rest = await tags({ limit: 2, offset: first.data.next_offset });
    expect(rest.data.tags[0]).not.toEqual(first.data.tags[1]);
  });

  it("reports an unknown vault as a tool error", async () => {
    const res = await client.callTool({ name: "list_tags", arguments: { vault: "nope" } });
    expect(res.isError).toBe(true);
  });
});
