import { type Accessor, createSignal, onSettled } from "solid-js";

import { viewportInsets } from "./viewport";

/** キーボードに隠れている画面下端の高さ (px) を追う。下端に固定した要素を持ち上げるのに使う */
export function useKeyboardInset(): Accessor<number> {
  const [inset, setInset] = createSignal(0);
  onSettled(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setInset(viewportInsets().bottom);
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  });
  return inset;
}
