import { useDocumentTitle } from "@/lib/use-document-title";

import { ConsentPage } from "../-components/ConsentPage";

// MCP クライアントの接続の前のログインの画面 (shared/mcp.ts の OAUTH_LOGIN_PATH)
export default function OAuthLoginPage() {
  useDocumentTitle("アプリの接続");
  return <ConsentPage step="login" />;
}
