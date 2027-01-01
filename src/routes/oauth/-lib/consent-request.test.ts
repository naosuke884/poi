import { describe, expect, it } from "vite-plus/test";

import { readConsentRequest } from "./consent-request";

const signed = (params: Record<string, string>) =>
  `?${new URLSearchParams({ ...params, exp: "1", sig: "s" }).toString()}`;

describe("readConsentRequest", () => {
  it("クライアント・板に関係する許可・戻る先のホストを読む", () => {
    const request = readConsentRequest(
      signed({
        client_id: "c1",
        scope: "offline_access memo:delete memo:read",
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      }),
    );
    expect(request).toMatchObject({
      clientId: "c1",
      scopes: ["memo:read", "memo:delete"],
      redirectHost: "claude.ai",
    });
  });

  it("Better Auth に送り返すクエリは、署名ごとそのまま持つ", () => {
    const search = signed({ client_id: "c1", scope: "memo:read" });
    expect(readConsentRequest(search)?.oauthQuery).toBe(search.slice(1));
  });

  it("ループバックへ戻すクライアントは、ポートまでホストとして出す", () => {
    const request = readConsentRequest(
      signed({ client_id: "c1", redirect_uri: "http://127.0.0.1:33418/callback" }),
    );
    expect(request?.redirectHost).toBe("127.0.0.1:33418");
  });

  it("署名の無いクエリ (画面を直接開いた) は読まない", () => {
    expect(readConsentRequest("?client_id=c1&scope=memo:read")).toBeNull();
    expect(readConsentRequest("")).toBeNull();
  });
});
