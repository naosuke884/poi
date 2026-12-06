import classes from "./Button.module.css";

export type ButtonVariant = "filled" | "light" | "default" | "outline-danger";
export type ButtonSize = "xs" | "compact" | "sm" | "md";

const VARIANT_CLASS: Record<ButtonVariant, string | undefined> = {
  filled: undefined,
  light: classes.light,
  default: classes.default,
  "outline-danger": classes.outlineDanger,
};
const SIZE_CLASS: Record<ButtonSize, string | undefined> = {
  xs: classes.xs,
  compact: classes.compact,
  sm: undefined,
  md: classes.md,
};

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/** ボタンのクラス名。リンクをボタンの見た目にするとき (<Link className={buttonClass({ variant: "light" })}>) に使う */
export function buttonClass({
  variant = "filled",
  size = "sm",
  fullWidth = false,
  className,
}: ButtonStyle = {}) {
  return [
    classes.button,
    VARIANT_CLASS[variant],
    SIZE_CLASS[size],
    fullWidth && classes.full,
    className,
  ]
    .filter(Boolean)
    .join(" ");
}
