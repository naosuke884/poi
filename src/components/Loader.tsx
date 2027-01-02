import classes from "./Loader.module.css";

export function Loader(props: { size?: "xs" | "sm" | "md"; color?: string; class?: string }) {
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
