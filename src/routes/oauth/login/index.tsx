import { useDocumentTitle } from "@/lib/use-document-title";

import { ConsentPage } from "../-components/ConsentPage";

export default function OAuthLoginPage() {
  useDocumentTitle("アプリの接続");
  return <ConsentPage step="login" />;
}
