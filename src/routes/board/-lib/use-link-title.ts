import { type Accessor, createSignal, onSettled } from "solid-js";

import { loadLinkPreview, settledLinkPreview } from "./link-preview";

/**
 * リンクの行き先のページの題名。url が null なら取りに行かない。取れるまでと取れなかったときは null。
 * el が画面に近づいてから取りに行く (開いただけで、板じゅうのリンクを取りに行かないように)。
 * url はリンクを描いた時点のものだけを見る (url を追って取り直さない): 本文が変わるとリンクは作り直されるので、
 * 同じリンクの url が後から変わることはない
 */
export function useLinkTitle(
  url: Accessor<string | null>,
  el: Accessor<HTMLElement | undefined>,
): Accessor<string | null> {
  // 題名そのものは取り終えたプレビュー (settledLinkPreview) から読む (URL ごとに持つので、URL が変わった直後に
  // 前の URL の題名を出さない)。ここでは取り終えたときに読み直させるだけ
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
    // IntersectionObserver の無い環境 (テストの jsdom など) では、すぐ取りに行く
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
      // 画面に入る少し前から取りに行く (スクロールして見えたときには置き換わっているように)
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
