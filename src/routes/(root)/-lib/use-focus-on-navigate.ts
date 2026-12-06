import { useLocation } from "@solidjs/router";
import { createEffect } from "solid-js";

import { focusPageStart } from "./focus-page-start";

/**
 * ページを移ったら、フォーカスを新しいページの先頭 (h1) へ移す (#121)。
 * SPA の遷移ではフォーカスが押したメニュー項目 (消えた要素) や body に残り、スクリーンリーダーでは
 * 移ったことが分からない。見出しに移せば、そのページの名前が読み上げられる。
 * 最初の表示 (前のパスが無い) と、パスが変わらない遷移 (ハッシュだけの変更など) では動かさない。
 * ルーターは移った先のページが揃うまで前のパスのままにするので、パスが変わった時には新しいページが描かれている
 */
export function useFocusOnNavigate() {
  const location = useLocation();
  createEffect(
    () => location.pathname,
    (path, prev) => {
      if (prev === undefined || path === prev) return;
      const main = document.getElementById("main");
      if (main) focusPageStart(main);
    },
  );
}
