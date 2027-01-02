import { dynamic, type JSX } from "@solidjs/web";
import { omit } from "solid-js";

import classes from "./VisuallyHidden.module.css";

export function VisuallyHidden(
  props: JSX.HTMLAttributes<HTMLElement> & { as?: "span" | "div" | "h1" | "h2" },
) {
  const rest = omit(props, "as", "class");
  const Tag = dynamic(() => props.as ?? "span");
  return <Tag class={[classes.hidden, props.class]} {...rest} />;
}
