import { type McpScope, mcpScopesIn } from "@shared/mcp";

/** 同意の画面に来た認可のリクエスト (画面の URL の、Better Auth が署名したクエリ) */
export type ConsentRequest = {
  clientId: string;
  /** 求められた許可のうち、板に何ができるか。offline_access などは含めない */
  scopes: McpScope[];
  /** 許可したあとに戻る先のホスト。動的登録ではクライアントの名前は自己申告なので、どこへ渡すのかも見せる */
  redirectHost: string | null;
  /** Better Auth の同意のエンドポイントに、そのまま送り返すクエリ (先頭の ? を除く) */
  oauthQuery: string;
};

/** URL のクエリから認可のリクエストを読む。署名の無いクエリ (この画面を直接開いたなど) は null */
export function readConsentRequest(search: string): ConsentRequest | null {
  const params = new URLSearchParams(search);
  const clientId = params.get("client_id");
  if (!clientId || !params.get("sig")) return null;
  let redirectHost: string | null = null;
  try {
    redirectHost = new URL(params.get("redirect_uri") ?? "").host || null;
  } catch {
    // 戻る先が URL でなければ出さない (Better Auth が認可の前に断っている)
  }
  return {
    clientId,
    scopes: mcpScopesIn(params.get("scope")),
    redirectHost,
    oauthQuery: params.toString(),
  };
}
