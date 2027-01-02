import { type JSX, Portal } from "@solidjs/web";

import classes from "./Affix.module.css";

// その場に描かず body へのポータルに出すのは、祖先に transform や contain があると position: fixed が
// 画面ではなくその要素に対して効いてしまうため
export function Affix(props: { style: JSX.CSSProperties; class?: string; children: JSX.Element }) {
  return (
    <Portal>
      <div class={[classes.affix, props.class]} style={props.style}>
        {props.children}
      </div>
    </Portal>
  );
}
