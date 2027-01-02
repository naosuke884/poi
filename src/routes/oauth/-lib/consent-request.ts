import { type McpScope, mcpScopesIn } from "@shared/mcp";

export type ConsentRequest = {
  clientId: string;
  scopes: McpScope[];
  // クライアントの名前だけを見せないのは、動的登録では名前が自己申告のため
  redirectHost: string | null;
  oauthQuery: string;
};

export function readConsentRequest(search: string): ConsentRequest | null {
  const params = new URLSearchParams(search);
  const clientId = params.get("client_id");
  if (!clientId || !params.get("sig")) return null;
  let redirectHost: string | null = null;
  try {
    redirectHost = new URL(params.get("redirect_uri") ?? "").host || null;
  } catch {
    // 戻る先が URL でないときに断らないのは、Better Auth が認可の前に断っているため
  }
  return {
    clientId,
    scopes: mcpScopesIn(params.get("scope")),
    redirectHost,
    oauthQuery: params.toString(),
  };
}
