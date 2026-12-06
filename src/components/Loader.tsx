import classes from "./Loader.module.css";

/** 処理中を示す回るリング。役割を持たないので、読み上げる文言は呼び出し側のライブリージョンに置く */
export function Loader(props: {
  size?: "xs" | "sm" | "md";
  /** 既定は藍。ボタンの中では currentColor にして文字色に合わせる */
  color?: string;
  class?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-loader=""
      class={[
        classes.loader,
        props.size && props.size !== "md" && classes[props.size],
        props.class,
      ]}
      style={props.color ? { "--loader-color": props.color } : undefined}
    />
  );
}
