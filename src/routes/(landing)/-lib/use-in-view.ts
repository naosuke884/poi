import { type Accessor, createSignal, onSettled } from "solid-js";

/**
 * 要素が読める位置に見えている間だけ true。図のアニメーションを、見えるまで (と画面の外にある間) 止めておくのに使う。
 * IntersectionObserver が無い環境では false のまま (動く前の最初の絵で止まる)。
 * ref は見張る要素に渡す
 */
export function useInView(): { ref: (element: Element) => void; inView: Accessor<boolean> } {
  let element: Element | undefined;
  const [inView, setInView] = createSignal(false);
  onSettled(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    // 画面の下の端に少し顔を出しただけでは始めない (下の端で再生し終わって、見たときには止まっている)。
    // 下 15% を除いた範囲に 6 割が入ったら動かす
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.6,
      rootMargin: "0px 0px -15% 0px",
    });
    observer.observe(element);
    return () => observer.disconnect();
  });
  return {
    ref: (el) => {
      element = el;
    },
    inView,
  };
}
