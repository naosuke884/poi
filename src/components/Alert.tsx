import type { JSX } from "@solidjs/web";
import { children, createUniqueId, omit, Show } from "solid-js";

import classes from "./Alert.module.css";

// role を渡せるようにしているのは、常にマウントしたライブリージョンの中 (OfflineBanner など) で role="alert" のままだと
// 読み上げが二重になるため (#126)
export function Alert(
  props: Omit<JSX.HTMLAttributes<HTMLDivElement>, "title"> & {
    tone: "attention" | "danger";
    title?: JSX.Element;
  },
) {
  const rest = omit(props, "tone", "title", "class", "children", "role");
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
