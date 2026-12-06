import { type JSX, Portal } from "@solidjs/web";
import { type Accessor, createContext, createSignal, Show, useContext } from "solid-js";

import classes from "./HeaderSlot.module.css";

/**
 * ヘッダーの差し込み口。ページ (ルート) が自分用の操作をヘッダーに出すために使う
 * (板の追加ボタン・保存状態など)。
 * 外枠 (RootLayout) が HeaderSlotProvider で全体を包み、ヘッダーの中の HeaderSlotTarget の位置に、
 * ページが描画した HeaderSlot の中身を portal で出す。
 * ヘッダーはページのことを知らずに済み、ページの状態はページの中 (props) だけで受け渡せる
 */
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

/**
 * ヘッダーの中の差し込み位置。中身はヘッダーの並びの子として並ぶ (HeaderSlot.module.css)
 */
export function HeaderSlotTarget() {
  const ctx = useContext(TargetContext);
  return <div ref={(el) => ctx?.setTarget(el)} data-header-slot="" class={classes.target} />;
}

/** 中身をヘッダーの差し込み位置に出す (Provider の外や、差し込み位置がまだ無いときは何も出さない) */
export function HeaderSlot(props: { children: JSX.Element }) {
  const ctx = useContext(TargetContext);
  return (
    <Show when={ctx?.target()}>
      {(target) => <Portal mount={target()}>{props.children}</Portal>}
    </Show>
  );
}
