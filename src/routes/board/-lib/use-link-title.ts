import { type Accessor, createSignal, onSettled } from "solid-js";

import { loadLinkPreview, settledLinkPreview } from "./link-preview";

// 描いてすぐではなく el が画面に近づいてから取りに行くのは、開いただけで板じゅうのリンクを取りに行かないため。
// url を追って取り直さないのは、本文が変わるとリンクは作り直され、同じリンクの url が後から変わることはないため
export function useLinkTitle(
  url: Accessor<string | null>,
  el: Accessor<HTMLElement | undefined>,
): Accessor<string | null> {
  // 題名をこのフックのシグナルに持たず settledLinkPreview から読むのは、URL ごとに持つので、URL が変わった直後に
  // 前の URL の題名を出さないため
  const [version, loaded] = createSignal(0);
  onSettled(() => {
    const u = url();
    if (!u || settledLinkPreview(u) !== undefined) return;
    let alive = true;
    const load = () =>
      void loadLinkPreview(u).then(() => {
        if (alive) loaded((n) => n + 1);
      });
    const target = el();
    if (!target || typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        alive = false;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        load();
      },
      // 画面に入ってからにしないのは、スクロールして見えたときには置き換わっているようにするため
      { rootMargin: "200px 0px" },
    );
    observer.observe(target);
    return () => {
      alive = false;
      observer.disconnect();
    };
  });
  return () => {
    version();
    const u = url();
    return u ? (settledLinkPreview(u)?.title ?? null) : null;
  };
}
