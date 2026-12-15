import { type Accessor, onSettled } from "solid-js";

import { viewportInsets } from "./viewport";

/** 画面の端と、位置の基準 (親) からそれぞれ空けておく間 (px) */
const GAP = 8;
const OFFSET = 4;

/** 下に開いたときに見えていてほしい最低の高さ (px)。入力欄と一覧の数行ほど。これより狭く、上の方が広ければ上に開く */
export const MIN_PANEL_HEIGHT = 240;

/**
 * 親 (位置の基準) に添えて浮かせる欄 (el。popover="manual" を付けておく) を、最前面 (top layer) に出す。
 * top layer はどの z-index よりも上なので、固定のヘッダーや絞り込みの帯の下に潜らない
 * (z-index を上げるだけにしないのは、カードの重なりの文脈の中では、外の固定の要素より上に出せないため)。
 * top layer の要素は画面に対して置かれるので、親の位置を CSS 変数に入れる (CSS が置き方を決める):
 * - `--panel-right` / `--panel-width`: 親の右端と幅
 * - 下に開くときは `--panel-top`、上に開くとき (data-placement="top") は `--panel-bottom`。開いた向きの高さは `--panel-space`
 * - `--keyboard-inset` / `--visible-height`: キーボードに隠れた下端の高さと、見えている範囲の高さ (画面の下から出すとき用)
 * ページや一覧がスクロールしたら置き直す (親に付いていく)
 */
export function useTopLayerPanel(element: Accessor<HTMLElement | undefined>): void {
  // 欄が画面に付いてから (ref の時点ではまだ付いておらず、親も寸法も取れない)
  onSettled(() => {
    const el = element();
    const anchor = el?.parentElement;
    if (!el || !anchor) return;
    // Popover API の無いブラウザでは、CSS の z-index で重ねるだけになる
    if (typeof el.showPopover === "function" && !el.matches(":popover-open")) el.showPopover();
    const set = (name: string, px: number) => el.style.setProperty(name, `${Math.round(px)}px`);

    // 開く向きは開いたときと画面の大きさが変わったときだけ決め直す (スクロールのたびに決め直すと、
    // 境目でスクロールするたびに欄が上下に跳ね、入力欄がポインタの下から逃げる)
    let up = false;
    const place = (choose: boolean) => {
      const r = anchor.getBoundingClientRect();
      // fixed の要素の下端は、スクロールバーを除いた高さ (clientHeight) から測る
      const height = document.documentElement.clientHeight;
      // 場所の広さは見えている範囲 (ソフトキーボードを除く) で測る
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
    // 欄の中 (タグの一覧) のスクロールでは親は動かない
    const follow = (e: Event) => {
      if (!(e.target instanceof Node && el.contains(e.target))) place(false);
    };
    update();
    const vv = window.visualViewport;
    // 板の中のスクロールできる要素 (セクションの本文など) のスクロールも拾う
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
