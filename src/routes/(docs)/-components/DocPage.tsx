import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { SiteFooter } from "@/components/SiteFooter";
import { useDocumentTitle } from "@/lib/use-document-title";

import classes from "./DocPage.module.css";
import typography from "@/components/typography.module.css";

export function DocPage(props: {
  title: string;
  heading?: JSX.Element;
  updatedAt?: string;
  children: JSX.Element;
}) {
  useDocumentTitle(() => props.title);
  return (
    <div class={classes.page}>
      <h1 class={classes.title} tabindex={-1}>
        {props.heading ?? props.title}
      </h1>
      <Show when={props.updatedAt}>
        {(updatedAt) => <p class={classes.updatedAt}>最終更新日: {updatedAt()}</p>}
      </Show>
      <div class={classes.body}>{props.children}</div>
      <a href="/" class={[typography.link, typography.sm]}>
        トップへ戻る
      </a>
      <SiteFooter />
    </div>
  );
}
