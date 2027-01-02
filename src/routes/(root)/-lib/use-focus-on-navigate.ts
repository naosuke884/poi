import { useLocation } from "@solidjs/router";
import { createEffect } from "solid-js";

import { focusPageStart } from "./focus-page-start";

/**
 * フォーカスをそのままにしないのは、SPA の遷移ではフォーカスが押したメニュー項目 (消えた要素) や body に残り、
 * スクリーンリーダーでは移ったことが分からないため (#121)。
 * 新しいページが描かれるのを待たないのは、ルーターは移った先のページが揃うまで前のパスのままにするため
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
