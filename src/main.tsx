import { render } from "@solidjs/web";

import { removeByPrefix } from "@/lib/local-storage";
// ホーム画面への追加 (beforeinstallprompt) は最初の描画より先に飛んでくることがあるので、
// 受け取り口をここで先に用意しておく (副作用だけの import)
import "@/lib/install-prompt";
import { pruneBoardCaches } from "@/lib/offline-caches";

import { App, Router } from "./router";

// セクションの折り畳み機能は 2026-09 に廃止した (#51)。端末ごとに localStorage へ
// 記録していた頃の残りを消す (しばらく経ったらこの行ごと消してよい)
removeByPrefix("poi:collapsed:v1:");
// オフライン用の板のキャッシュから、期限を過ぎたセクションの本文を消す (issue #115)
pruneBoardCaches();

const rootElement = document.getElementById("root")!;

// トップと使い方の初期 HTML には、ビルド時に描画したページが入っている (landing.html など。issue #157)。
// その HTML はハイドレーションせず、同じものを描いて置き換える (ハイドレーションにはサーバーとブラウザで
// 同じ木を描く Solid の SSR の仕組みが要り、プリレンダーはそれを使っていない)。render() は中身を消さずに
// 足すので、表示中のページのコード (遅延読み込みのチャンク) を先に読んでから消し、空の画面を挟まない
if (rootElement.hasChildNodes()) {
  await Router.match(location.pathname).at(-1)?.info?.preload?.();
  rootElement.textContent = "";
}
render(() => <App />, rootElement);
