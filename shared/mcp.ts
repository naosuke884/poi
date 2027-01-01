// MCP クライアント (AI エージェント) から板を使うための接続。Worker (OAuth の認可サーバーと /mcp) と、
// 同意の画面・接続中のクライアントの一覧 (src) で共有する

/** MCP サーバーの入口のパス。トークンの audience (resource) はこのパスのオリジン付きの URL */
export const MCP_PATH = "/mcp";

/** MCP クライアントの接続の前にログインする画面のパス (Better Auth の loginPage) */
export const OAUTH_LOGIN_PATH = "/oauth/login";

/** MCP クライアントの接続に同意する画面のパス (Better Auth の consentPage) */
export const OAUTH_CONSENT_PATH = "/oauth/consent";

/**
 * MCP クライアントが求められる許可と、同意の画面に出す名前。
 * offline_access (リフレッシュトークン) はここに入れない: 板に何ができるかを変えないので、同意の画面に出さない
 */
export const MCP_SCOPES = {
  "memo:read": "メモを読む",
  "memo:delete": "メモを削除する",
} as const;

export type McpScope = keyof typeof MCP_SCOPES;

/** 許可の範囲の文字列 (空白区切り) のうち、MCP_SCOPES にあるものを、MCP_SCOPES の順に返す */
export function mcpScopesIn(scope: string | null | undefined): McpScope[] {
  const requested = new Set(scope?.split(" "));
  return (Object.keys(MCP_SCOPES) as McpScope[]).filter((s) => requested.has(s));
}
