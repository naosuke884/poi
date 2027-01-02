import { type Accessor, onSettled } from "solid-js";

import { viewportInsets } from "./viewport";

const GAP = 8;
const OFFSET = 4;

export const MIN_PANEL_HEIGHT = 240;

// 欄を top layer に出し、z-index を上げるだけにしないのは、カードの重なりの文脈の中では、外の固定の要素
// (ヘッダーや絞り込みの帯) より上に出せないため
export function useTopLayerPanel(element: Accessor<HTMLElement | undefined>): void {
  // ref の時点で置かないのは、欄がまだ画面に付いておらず、親も寸法も取れないため
  onSettled(() => {
    const el = element();
    const anchor = el?.parentElement;
    if (!el || !anchor) return;
    if (typeof el.showPopover === "function" && !el.matches(":popover-open")) el.showPopover();
    const set = (name: string, px: number) => el.style.setProperty(name, `${Math.round(px)}px`);

    // スクロールのたびに開く向きを決め直さないのは、境目でスクロールするたびに欄が上下に跳ね、入力欄がポインタの
    // 下から逃げるため
    let up = false;
    const place = (choose: boolean) => {
      const r = anchor.getBoundingClientRect();
      // innerHeight で測らないのは、fixed の要素の下端はスクロールバーを除いた高さ (clientHeight) から測るため
      const height = document.documentElement.clientHeight;
      const vv = window.visualViewport;
      const visibleTop = vv ? vv.offsetTop : 0;
      const visibleBottom = vv ? vv.offsetTop + vv.height : height;
      const below = visibleBottom - r.bottom - OFFSET - GAP;
      const above = r.top - visibleTop - OFFSET - GAP;
      if (choose) up = below < MIN_PANEL_HEIGHT && above > below;
      el.dataset.placement = up ? "top" : "bottom";
      set("--panel-right", document.documentElement.clientWidth - r.right);
      set("--panel-width", r.width);
      set("--panel-top", r.bottom + OFFSET);
      set("--panel-bottom", height - r.top + OFFSET);
      set("--panel-space", Math.max(0, up ? above : below));
    };
    const fitKeyboard = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      set("--keyboard-inset", viewportInsets().bottom);
      set("--visible-height", vv.height);
    };
    const update = () => {
      place(true);
      fitKeyboard();
    };
    const follow = (e: Event) => {
      if (!(e.target instanceof Node && el.contains(e.target))) place(false);
    };
    update();
    const vv = window.visualViewport;
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", update);
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", fitKeyboard);
    return () => {
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", update);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", fitKeyboard);
    };
  });
}
