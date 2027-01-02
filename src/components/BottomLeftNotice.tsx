import type { JSX } from "@solidjs/web";
import { children, omit, Show } from "solid-js";

import { affixInset } from "@/lib/affix";

import { Affix } from "./Affix";
import { CloseButton } from "./IconButton";

import classes from "./BottomLeftNotice.module.css";

function noticeCloseLabel(title: unknown, closeLabel?: string) {
  if (closeLabel) return closeLabel;
  return typeof title === "string" && title ? `「${title}」を閉じる` : "通知を閉じる";
}

// 本文 (children) に置くボタンの上の余白をここで付けないのは、本文が文だけのときは要らないため
export function BottomLeftNotice(
  props: Omit<JSX.HTMLAttributes<HTMLDivElement>, "title" | "color"> & {
    title?: JSX.Element;
    color?: "red";
    raised?: boolean;
    onClose: () => void;
    closeLabel?: string;
  },
) {
  const rest = omit(
    props,
    "raised",
    "onClose",
    "closeLabel",
    "role",
    "title",
    "color",
    "children",
    "class",
  );
  const title = children(() => props.title);
  return (
    <Affix
      style={{
        bottom: `calc(${props.raised ? 72 : 16}px + env(safe-area-inset-bottom))`,
        "inset-inline-start": affixInset("left"),
      }}
    >
      <div
        role={props.role ?? "status"}
        class={[classes.notice, props.color === "red" && classes.red, props.class]}
        {...rest}
      >
        <div class={classes.body}>
          <Show when={title()}>
            <div class={classes.title}>{title()}</div>
          </Show>
          <div class={classes.description} data-with-title={title() ? "" : undefined}>
            {props.children}
          </div>
        </div>
        <CloseButton
          class={classes.close}
          aria-label={noticeCloseLabel(title(), props.closeLabel)}
          onClick={() => props.onClose()}
        />
      </div>
    </Affix>
  );
}
