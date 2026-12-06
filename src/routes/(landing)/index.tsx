import { useNavigate } from "@solidjs/router";
import { isServer } from "@solidjs/web";
import { onSettled } from "solid-js";

import { authClient } from "@/lib/auth-client";
import { readCachedUser } from "@/lib/session-cache";
import { useDocumentTitle } from "@/lib/use-document-title";

import { Landing } from "./-components/Landing";

// トップ: ランディング (何ができるか + ログイン導線)。誰が開いても同じ内容にする (issue #156)。
// ログイン済みの人は板 (/board) へ転送する。Cookie があれば Worker が先に 302 で返す (worker/site/pages.ts) が、
// ホーム画面に追加した後や 2 回目以降は Service Worker が landing.html を返して Worker を通らないので、ここでも転送する
// (この端末で前回ログインしていたときは、描画より前に public/boot.js も転送する)
export default function LandingPage() {
  useDocumentTitle();
  // ビルド時のプリレンダーでは転送の判定をしない (端末のキャッシュもセッションも無い)。ルーターのフックも呼ばない:
  // 遅延読み込みのページの中で呼ぶと、プリレンダーではルーターの文脈が見つからずに投げ、
  // landing.html がエラーの表示になる
  if (!isServer) {
    const navigate = useNavigate();
    // この端末で前回ログインしていたら、確かめずに板へ (セッション切れなら板のページがここへ戻す)。
    // ヘッダーのロゴなど、アプリの中からトップへ来たときに効く
    if (readCachedUser()) {
      navigate("/board", { replace: true });
    } else {
      // 端末のキャッシュが無くてもログインしていることがある (キャッシュを消した等)。表示した後で確かめて板へ
      onSettled(() => {
        let cancelled = false;
        authClient
          .getSession()
          .then(({ data }) => {
            if (data && !cancelled) navigate("/board", { replace: true });
          })
          // オフラインなどで確かめられなければランディングのまま
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      });
    }
  }
  return <Landing />;
}
