import { buttonClass } from "@/components/button-class";
import { SiteFooter } from "@/components/SiteFooter";
import { useDocumentTitle } from "@/lib/use-document-title";

import classes from "./NotFound.module.css";

/**
 * 知らないパスを開いたときのページ (ルートの表の *404。Worker は index.html を 404 で返す)。
 * ランディングのヒーローと同じく中央に寄せ、トップへ戻るボタンと、ドキュメントなどへ移れるフッターを置く
 */
export function NotFound() {
  useDocumentTitle("ページが見つかりません");
  return (
    <div class={classes.page}>
      <div class={classes.content}>
        <p class={classes.code}>404</p>
        {/* 見出しは番号でなく何が起きたかにする (読み上げで「404」とだけ聞いても分からない) */}
        <h1 class={classes.title} tabindex={-1}>
          ページが見つかりません
        </h1>
        <p class={classes.description}>
          URL が間違っているか、ページが移動または削除された可能性があります。
        </p>
        {/* 次にできることは一つなのでボタンにする。板の主な操作と同じく light で控えめに */}
        <a href="/" class={buttonClass({ variant: "light", className: classes.back })}>
          トップへ戻る
        </a>
      </div>
      {/* トップ以外 (ドキュメントなど) へも移れるように */}
      <SiteFooter />
    </div>
  );
}
