import type { JSX } from "@solidjs/web";
import { omit, type Ref, Show } from "solid-js";

import { Loader } from "./Loader";

import classes from "./IconButton.module.css";

export type IconButtonSize = "xs" | "sm" | "md" | "xl";

export interface IconButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "filled" | "subtle";
  color?: "gray" | "orange" | "red";
  size?: IconButtonSize;
  round?: boolean;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

// アイコンの色だけを変えるのに color を変えず --icon-button-icon-color を指定するのは、
// color を変えるとホバーの面まで色付きになるため
export function IconButton(props: IconButtonProps) {
  const rest = omit(
    props,
    "variant",
    "color",
    "size",
    "round",
    "loading",
    "disabled",
    "class",
    "type",
    "children",
    "ref",
  );
  const variant = () => props.variant ?? "filled";
  return (
    <button
      ref={props.ref}
      type={props.type ?? "button"}
      class={[
        classes.root,
        classes[variant()],
        variant() === "subtle" && classes[props.color ?? "gray"],
        classes[props.size ?? "md"],
        props.round && classes.round,
        props.class,
      ]}
      disabled={props.disabled || props.loading}
      data-loading={props.loading ? "" : undefined}
      {...rest}
    >
      <Show when={props.loading}>
        <span class={classes.loaderBox} aria-hidden="true">
          <Loader class={classes.loader} color="var(--icon-button-color)" />
        </span>
      </Show>
      <span class={classes.icon}>{props.children}</span>
    </button>
  );
}

export function CloseButton(
  props: Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    size?: IconButtonSize;
    ref?: Ref<HTMLButtonElement>;
  },
) {
  const rest = omit(props, "size", "class", "type", "ref");
  return (
    <button
      ref={props.ref}
      type={props.type ?? "button"}
      class={[classes.close, classes[props.size ?? "md"], props.class]}
      {...rest}
    >
      <CloseIcon />
    </button>
  );
}

// 形は Mantine の CloseIcon (MIT) から写したもの。Tabler の x にしないのは、線の太さと端の形が変わって閉じるボタンの見た目が変わるため
function CloseIcon() {
  return (
    <svg
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      class={classes.closeIcon}
    >
      <path
        d="M11.7816 4.03157C12.0062 3.80702 12.0062 3.44295 11.7816 3.2184C11.5571 2.99385 11.193 2.99385 10.9685 3.2184L7.50005 6.68682L4.03164 3.2184C3.80708 2.99385 3.44301 2.99385 3.21846 3.2184C2.99391 3.44295 2.99391 3.80702 3.21846 4.03157L6.68688 7.49999L3.21846 10.9684C2.99391 11.193 2.99391 11.557 3.21846 11.7816C3.44301 12.0061 3.80708 12.0061 4.03164 11.7816L7.50005 8.31316L10.9685 11.7816C11.193 12.0061 11.5571 12.0061 11.7816 11.7816C12.0062 11.557 12.0062 11.193 11.7816 10.9684L8.31322 7.49999L11.7816 4.03157Z"
        fill="currentColor"
        fill-rule="evenodd"
        clip-rule="evenodd"
      />
    </svg>
  );
}
