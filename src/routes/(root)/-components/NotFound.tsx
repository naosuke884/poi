import { buttonClass } from "@/components/button-class";
import { SiteFooter } from "@/components/SiteFooter";
import { useDocumentTitle } from "@/lib/use-document-title";

import classes from "./NotFound.module.css";

export function NotFound() {
  useDocumentTitle("ページが見つかりません");
  return (
    <div class={classes.page}>
      <div class={classes.content}>
        <p class={classes.code}>404</p>
        {/* 見出しを番号にしないのは、読み上げで「404」とだけ聞いても分からないため */}
        <h1 class={classes.title} tabindex={-1}>
          ページが見つかりません
        </h1>
        <p class={classes.description}>
          URL が間違っているか、ページが移動または削除された可能性があります。
        </p>
        {/* 文字のリンクにしないのは、次にできることが一つだけのため */}
        <a href="/" class={buttonClass({ variant: "light", className: classes.back })}>
          トップへ戻る
        </a>
      </div>
      <SiteFooter />
    </div>
  );
}
