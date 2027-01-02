export const MCP_PATH = "/mcp";

export const OAUTH_LOGIN_PATH = "/oauth/login";

export const OAUTH_CONSENT_PATH = "/oauth/consent";

// offline_access (リフレッシュトークン) を入れないのは、板に何ができるかを変えず、同意の画面に出す必要が無いため
export const MCP_SCOPES = {
  "memo:read": "メモを読む",
  "memo:delete": "メモを削除する",
} as const;

export type McpScope = keyof typeof MCP_SCOPES;

export function mcpScopesIn(scope: string | null | undefined): McpScope[] {
  const requested = new Set(scope?.split(" "));
  return (Object.keys(MCP_SCOPES) as McpScope[]).filter((s) => requested.has(s));
}
