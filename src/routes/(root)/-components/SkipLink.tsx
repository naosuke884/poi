import classes from "./SkipLink.module.css";

/** キーボード操作用: ヘッダーを飛ばして本文 (#main) へ移動するリンク。Tab でフォーカスしたときだけ見える */
export function SkipLink() {
  return (
    <a
      href="#main"
      class={classes.skipLink}
      // ルーターは今のページを指す <a> に aria-current="page" を付ける。#main も今のページなので付き、
      // 「今のページ」のリンクと読み上げられてしまう。書いてある aria-current はルーターが上書きしない
      aria-current="false"
      // href のまま移らせない: ルーターが同じオリジンの <a> を受け持ち、/#main へのページの移動として扱うので、
      // 移る前の確認 (保存していない変更があるときの確認) まで出てしまう。移動はせず、本文へフォーカスだけ移す
      onClick={(event) => {
        event.preventDefault();
        document.getElementById("main")?.focus();
      }}
    >
      本文へ移動
    </a>
  );
}
