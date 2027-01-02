import { type Accessor, createSignal, onSettled } from "solid-js";

import { viewportInsets } from "./viewport";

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
