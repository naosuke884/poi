import { describe, expect, it } from "vite-plus/test";

import { mcpScopesIn } from "./mcp";

describe("mcpScopesIn", () => {
  it("板に関係する許可だけを、決まった順に並べる", () => {
    expect(mcpScopesIn("offline_access memo:delete openid memo:read")).toEqual([
      "memo:read",
      "memo:delete",
    ]);
  });

  it("許可が無ければ空", () => {
    expect(mcpScopesIn(null)).toEqual([]);
    expect(mcpScopesIn("")).toEqual([]);
  });
});
