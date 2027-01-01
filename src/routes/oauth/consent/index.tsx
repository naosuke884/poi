import { useDocumentTitle } from "@/lib/use-document-title";

import { ConsentPage } from "../-components/ConsentPage";

// MCP クライアントの接続の同意の画面 (shared/mcp.ts の OAUTH_CONSENT_PATH)
export default function OAuthConsentPage() {
  useDocumentTitle("アプリの接続");
  return <ConsentPage step="consent" />;
}
