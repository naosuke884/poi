import { render } from "@solidjs/web";

import { removeByPrefix } from "@/lib/local-storage";
// 使う部品から読まないのは、beforeinstallprompt が最初の描画より先に飛んでくることがあるため
import "@/lib/install-prompt";
import { pruneBoardCaches } from "@/lib/offline-caches";

import { App, Router } from "./router";

removeByPrefix("poi:collapsed:v1:");
pruneBoardCaches();

const rootElement = document.getElementById("root")!;

// プリレンダーした HTML をハイドレーションしないのは、サーバーとブラウザで同じ木を描く Solid の SSR の仕組みが要り、
// プリレンダーはそれを使っていないため (issue #157)。表示中のページのコードを読む前に消さないのは、空の画面を挟むため
if (rootElement.hasChildNodes()) {
  await Router.match(location.pathname).at(-1)?.info?.preload?.();
  rootElement.textContent = "";
}
render(() => <App />, rootElement);
