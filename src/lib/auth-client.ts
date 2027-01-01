import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";
import { multiSessionClient } from "better-auth/client/plugins";

import { fromExternalStore } from "./external-store";

// 同一オリジンの /api/auth を叩くので baseURL 指定は不要。
// multiSession: アカウント切り替え (UserMenu)。setActive が useSession の再取得も発火する。
// oauthProviderClient: MCP クライアントの接続の画面 (/oauth/login・/oauth/consent) から始めたログインに、認可のリクエスト
// (画面の URL の署名付きのクエリ) を添える。Google から戻ったあと、Better Auth がそのまま同意の画面へ送り返す。

// better-auth/solid は使わない: Solid 1 の solid-js/store を import していて、Solid 2 では読み込めない
export const authClient = createAuthClient({
  plugins: [multiSessionClient(), oauthProviderClient()],
});

type SessionState = ReturnType<typeof authClient.useSession.get>;

/** セッションを確かめている途中 (プリレンダーではこの表示になる) */
const PENDING: SessionState = {
  data: null,
  error: null,
  isPending: true,
  isRefetching: false,
  refetch: async () => {},
};

/** ログイン中のセッション (useSession の値) を、変わるたびに読み直せる形で返す。部品の中で呼ぶ */
export function useSessionState() {
  return fromExternalStore(
    (onChange) => authClient.useSession.subscribe(onChange),
    () => authClient.useSession.get(),
    PENDING,
  );
}

// Google OAuth を開始する (ヘッダーのログインと UserMenu のアカウント追加で共通)。
// 成功するとそのまま Google へ遷移する。開始できなかったとき (オフライン等) は throw する
export async function startGoogleLogin(): Promise<void> {
  const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/board" });
  if (error) throw error;
}
