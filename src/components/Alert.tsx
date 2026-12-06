import type { JSX } from "@solidjs/web";
import { children, createUniqueId, omit, Show } from "solid-js";

import classes from "./Alert.module.css";

/**
 * 画面上部の案内。既定の役割は role="alert" (読み上げを割り込ませる)。
 * 常にマウントしたライブリージョンの中に置くとき (OfflineBanner など) は role="note" を渡して二重の読み上げを避ける (#126)
 */
export function Alert(
  props: Omit<JSX.HTMLAttributes<HTMLDivElement>, "title"> & {
    tone: "attention" | "danger";
    title?: JSX.Element;
  },
) {
  const rest = omit(props, "tone", "title", "class", "children", "role");
  // 見出しを案内の名前にする (role="note" などの名前が読み上げられるように)
  const titleId = createUniqueId();
  const title = children(() => props.title);
  return (
    <div
      role={props.role ?? "alert"}
      aria-labelledby={title() ? titleId : undefined}
      class={[classes.alert, classes[props.tone], props.class]}
      {...rest}
    >
      <div class={classes.body}>
        <Show when={title()}>
          <div id={titleId} class={classes.title}>
            {title()}
          </div>
        </Show>
        <div>{props.children}</div>
      </div>
    </div>
  );
}
