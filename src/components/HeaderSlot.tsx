import { type JSX, Portal } from "@solidjs/web";
import { type Accessor, createContext, createSignal, Show, useContext } from "solid-js";

import classes from "./HeaderSlot.module.css";

// ページの操作 (板の追加ボタン・保存状態など) をヘッダーの部品にせず portal で差し込むのは、
// ヘッダーの部品にするとヘッダーがページのことを知り、ページの状態をページの外へ受け渡すことになるため
const TargetContext = createContext<{
  target: Accessor<HTMLElement | undefined>;
  setTarget: (el: HTMLElement) => void;
} | null>(null);

export function HeaderSlotProvider(props: { children: JSX.Element }) {
  const [target, setTarget] = createSignal<HTMLElement>();
  return (
    <TargetContext value={{ target, setTarget: (el) => setTarget(el) }}>
      {props.children}
    </TargetContext>
  );
}

export function HeaderSlotTarget() {
  const ctx = useContext(TargetContext);
  return <div ref={(el) => ctx?.setTarget(el)} data-header-slot="" class={classes.target} />;
}

export function HeaderSlot(props: { children: JSX.Element }) {
  const ctx = useContext(TargetContext);
  return (
    <Show when={ctx?.target()}>
      {(target) => <Portal mount={target()}>{props.children}</Portal>}
    </Show>
  );
}
