import { useNavigate } from "@solidjs/router";
import { isServer } from "@solidjs/web";
import { onSettled } from "solid-js";

import { authClient } from "@/lib/auth-client";
import { readCachedUser } from "@/lib/session-cache";
import { useDocumentTitle } from "@/lib/use-document-title";

import { Landing } from "./-components/Landing";

// 板への転送を Worker の 302 (worker/site/pages.ts) に任せきらないのは、ホーム画面に追加した後や 2 回目以降は
// Service Worker が landing.html を返して Worker を通らないため
export default function LandingPage() {
  useDocumentTitle();
  // プリレンダーでルーターのフックを呼ばないのは、遅延読み込みのページの中で呼ぶとルーターの文脈が見つからずに投げ、
  // landing.html がエラーの表示になるため
  if (!isServer) {
    const navigate = useNavigate();
    // セッションを確かめてから移らないのは、切れていても板のページがここへ戻すため
    if (readCachedUser()) {
      navigate("/board", { replace: true });
    } else {
      onSettled(() => {
        let cancelled = false;
        authClient
          .getSession()
          .then(({ data }) => {
            if (data && !cancelled) navigate("/board", { replace: true });
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      });
    }
  }
  return <Landing />;
}
