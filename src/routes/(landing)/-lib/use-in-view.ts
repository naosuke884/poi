import { type Accessor, createSignal, onSettled } from "solid-js";

export function useInView(): { ref: (element: Element) => void; inView: Accessor<boolean> } {
  let element: Element | undefined;
  const [inView, setInView] = createSignal(false);
  onSettled(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    // 画面の下の端に少し顔を出しただけで始めないのは、下の端で再生し終わって、見たときには止まっているため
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
