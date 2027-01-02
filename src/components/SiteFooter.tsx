import { X_URL } from "./contact";
import { ContactLink } from "./ContactLink";

import classes from "./SiteFooter.module.css";

// リンクを「・」でつながないのは、狭い画面で「・」が行末に残って見た目が崩れるため (#140)
export function SiteFooter() {
  return (
    <footer class={classes.footer}>
      <a href="/docs/guide" class={classes.link}>
        ドキュメント
      </a>
      <a href="/terms" class={classes.link}>
        利用規約
      </a>
      <a href="/privacy" class={classes.link}>
        プライバシーポリシー
      </a>
      <ContactLink class={classes.link}>問い合わせ</ContactLink>
      <a href={X_URL} target="_blank" rel="noopener noreferrer" class={classes.link}>
        X
      </a>
    </footer>
  );
}
