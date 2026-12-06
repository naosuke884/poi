import { type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";

import { buttonClass, type ButtonStyle } from "./button-class";
import { Loader } from "./Loader";

import classes from "./Button.module.css";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyle {
  /** 処理中。押せなくなり、スピナーを出す (文字は幅を保つため薄く残す) */
  loading?: boolean;
  /** 文字の前に置くアイコン */
  leftSection?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant,
  size,
  fullWidth,
  className,
  loading = false,
  leftSection,
  disabled,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, fullWidth, className })}
      disabled={disabled || loading}
      data-loading={loading || undefined}
      {...props}
    >
      <span className={classes.label}>
        {leftSection && <span className={classes.section}>{leftSection}</span>}
        {children}
      </span>
      {loading && (
        <span className={classes.spinner}>
          <Loader size="sm" color="currentColor" />
        </span>
      )}
    </button>
  );
}
