import classes from "./SkipLink.module.css";

export function SkipLink() {
  return (
    <a
      href="#main"
      class={classes.skipLink}
      // aria-current を省かないのは、ルーターが #main にも aria-current="page" を付け、
      // 「今のページ」のリンクと読み上げられてしまうため
      aria-current="false"
      // href のまま移らせないのは、ルーターが /#main へのページの移動として扱い、
      // 移る前の確認 (保存していない変更があるときの確認) まで出てしまうため
      onClick={(event) => {
        event.preventDefault();
        document.getElementById("main")?.focus();
      }}
    >
      本文へ移動
    </a>
  );
}
