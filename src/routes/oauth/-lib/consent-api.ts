import { authClient } from "@/lib/auth-client";

import type { ConsentRequest } from "./consent-request";

/**
 * 接続しようとしているクライアントの名前。ログインの前でも、署名付きの認可のリクエストがあれば読める。
 * 手続きの期限 (10 分) が切れたなどで読めなければ null
 */
export async function fetchClientName(request: ConsentRequest): Promise<string | null> {
  const { data, error } = await authClient.$fetch<{ client_name?: string }>(
    "/oauth2/public-client-prelogin",
    { method: "POST", body: { client_id: request.clientId, oauth_query: request.oauthQuery } },
  );
  if (error || !data) return null;
  return data.client_name ?? request.clientId;
}

/**
 * 許可する / しないを Better Auth に伝え、クライアントへ戻る URL を返す。
 * フォームの送信でなく fetch にするのは、CSP の form-action 'self' が、送信から外のクライアントへの転送を止めうるため。
 * 伝えられなければ (手続きの期限切れ・ログインが切れたなど) throw する
 */
export async function answerConsent(request: ConsentRequest, accept: boolean): Promise<string> {
  const { data, error } = await authClient.$fetch<{ url: string }>("/oauth2/consent", {
    method: "POST",
    body: { accept, oauth_query: request.oauthQuery },
  });
  if (error || !data) throw new Error("consent failed");
  return data.url;
}
