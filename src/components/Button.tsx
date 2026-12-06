import type { JSX } from "@solidjs/web";
import { children, omit, type Ref, Show } from "solid-js";

import { buttonClass, type ButtonStyle } from "./button-class";
import { Loader } from "./Loader";

import classes from "./Button.module.css";

export interface ButtonProps
  extends JSX.ButtonHTMLAttributes<HTMLButtonElement>, Omit<ButtonStyle, "className"> {
  /** 処理中。押せなくなり、スピナーを出す (文字は幅を保つため薄く残す) */
  loading?: boolean;
  /** 文字の前に置くアイコン */
  leftSection?: JSX.Element;
  ref?: Ref<HTMLButtonElement>;
}

export function Button(props: ButtonProps) {
  const rest = omit(
    props,
    "variant",
    "size",
    "fullWidth",
    "class",
    "loading",
    "leftSection",
    "disabled",
    "type",
    "children",
    "ref",
  );
  const leftSection = children(() => props.leftSection);
  return (
    <button
      ref={props.ref}
      type={props.type ?? "button"}
      class={[
        buttonClass({ variant: props.variant, size: props.size, fullWidth: props.fullWidth }),
        props.class,
      ]}
      disabled={props.disabled || props.loading}
      data-loading={props.loading ? "" : undefined}
      {...rest}
    >
      <span class={classes.label}>
        <Show when={leftSection()}>
          <span class={classes.section}>{leftSection()}</span>
        </Show>
        {props.children}
      </span>
      <Show when={props.loading}>
        <span class={classes.spinner}>
          <Loader size="sm" color="currentColor" />
        </span>
      </Show>
    </button>
  );
}
