import { dynamic, type JSX } from "@solidjs/web";
import { omit } from "solid-js";

import classes from "./VisuallyHidden.module.css";

/** 読み上げだけに出す文字。ライブリージョン (role="status") や画面に出さない見出しに使う */
export function VisuallyHidden(
  props: JSX.HTMLAttributes<HTMLElement> & { as?: "span" | "div" | "h1" | "h2" },
) {
  const rest = omit(props, "as", "class");
  const Tag = dynamic(() => props.as ?? "span");
  return <Tag class={[classes.hidden, props.class]} {...rest} />;
}
