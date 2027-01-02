import { authClient } from "@/lib/auth-client";
import { isNetworkError } from "@/lib/offline";
import { clearOfflineCaches } from "@/lib/offline-caches";
import { type CachedUser, readCachedUser, writeCachedUser } from "@/lib/session-cache";

export type LoginContext = { session: { user: CachedUser } | null };

// 板を開く前の判定で待たず、板のデータの取得 (ルートの preload) の中で呼ぶのは、先に待つと、これが済むまで
// 画面のチャンクの取得が始まらないため (issue #110)
export async function getLoginState(): Promise<LoginContext> {
  let result: Awaited<ReturnType<typeof authClient.getSession>>;
  try {
    result = await authClient.getSession();
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    const cached = readCachedUser();
    return { session: cached ? { user: cached } : null };
  }
  const { data, error } = result;
  // サーバがエラーを返したときに未ログイン扱いにしないのは、ユーザー情報のキャッシュが残ったままランディングへ戻すと、
  // ランディングがそれを見て板へ転送し、行き来が止まらなくなるため (issue #156)
  if (error) throw new Error("ログイン状態を確認できませんでした");
  if (!data) {
    clearOfflineCaches();
    return { session: null };
  }
  writeCachedUser(data.user);
  return { session: data };
}
