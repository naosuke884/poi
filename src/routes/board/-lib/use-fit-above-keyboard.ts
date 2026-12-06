import { type Accessor, onSettled } from "solid-js";

/** 見えている範囲の端と、位置の基準 (親) からそれぞれ空けておく間 (px) */
const GAP = 8;
const OFFSET = 4;

/** 浮かせる欄の、見えていてほしい最低の高さ (px)。入力欄と一覧の 3 行ほど */
export const MIN_VISIBLE_HEIGHT = 160;

/**
 * 親 (位置の基準) の下に浮かせる欄 (el) を、実際に見えている範囲 (visual viewport) に収める。
 * 開く向きを data-placement に、その向きで見えている高さを CSS 変数 `--visible-height` に入れる (CSS が max-height に使う)。
 * dvh はソフトキーボードでは縮まない (iOS Safari も Chrome も layout viewport を縮めない) ので、CSS だけでは
 * キーボードの裏へはみ出す。
 * キーボードが開いて下に MIN_VISIBLE_HEIGHT が見えなくなったら、まずページをスクロールして持ち上げる
 * (親が見えている範囲の上端に来るまで)。ページの末尾で持ち上げきれず、上の方が広ければ上に開く。
 * 最初から上に開かないのは、タグのボタンのある上の行は画面の上の方にあることが多く、上には場所が無いことが多いため。
 * 指やホイールでスクロールし始めたらページを動かさない (読もうとしている場所を引き戻さないように。#137)
 */
export function useFitAboveKeyboard(element: Accessor<HTMLElement | undefined>): void {
  // 欄が画面に付いてから測る (ref の時点ではまだ付いておらず、親も寸法も取れない)
  onSettled(() => {
    const el = element();
    const anchor = el?.parentElement;
    const vv = window.visualViewport;
    if (!el || !anchor || !vv) return;
    let follow = true;
    let placement: "bottom" | "top" = "bottom";
    const space = () => {
      const r = anchor.getBoundingClientRect();
      const visibleBottom = vv.offsetTop + vv.height - GAP;
      // 上に開くとき、親そのものがキーボードの裏にあれば、欄の下端を見えている範囲の下端まで持ち上げる
      const lift = Math.max(0, r.top - OFFSET - visibleBottom);
      return {
        bottom: visibleBottom - r.bottom - OFFSET,
        top: r.top - lift - vv.offsetTop - OFFSET - GAP,
        lift,
      };
    };
    const apply = () => {
      const s = space();
      el.dataset.placement = placement;
      el.style.setProperty("--visible-height", `${Math.max(0, Math.floor(s[placement]))}px`);
      el.style.setProperty("--lift", `${placement === "top" ? Math.ceil(s.lift) : 0}px`);
    };
    const fit = () => {
      let s = space();
      if (follow && s.bottom < MIN_VISIBLE_HEIGHT) {
        const by = Math.min(MIN_VISIBLE_HEIGHT - s.bottom, s.top + OFFSET);
        if (by > 0) {
          window.scrollBy(0, by);
          s = space();
        }
      }
      placement = s.bottom >= MIN_VISIBLE_HEIGHT || s.bottom >= s.top ? "bottom" : "top";
      apply();
    };
    const disarm = () => {
      follow = false;
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", apply);
    window.addEventListener("scroll", apply, { passive: true });
    window.addEventListener("touchmove", disarm, { passive: true });
    window.addEventListener("wheel", disarm, { passive: true });
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", apply);
      window.removeEventListener("scroll", apply);
      window.removeEventListener("touchmove", disarm);
      window.removeEventListener("wheel", disarm);
    };
  });
}
