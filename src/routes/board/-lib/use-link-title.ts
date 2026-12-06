import { type RefObject, useEffect, useReducer } from "react";

import { loadLinkPreview, settledLinkPreview } from "./link-preview";

/**
 * リンクの行き先のページの題名。url が null なら取りに行かない。取れるまでと取れなかったときは null。
 * el が画面に近づいてから取りに行く (開いただけで、板じゅうのリンクを取りに行かないように)
 */
export function useLinkTitle(url: string | null, el: RefObject<HTMLElement | null>): string | null {
  // 題名そのものは取り終えたプレビュー (settledLinkPreview) から読む (URL ごとに持つので、URL が変わった直後に
  // 前の URL の題名を出さない)。ここでは取り終えたときに描き直すだけ
  const [, loaded] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!url || settledLinkPreview(url) !== undefined) return;
    let alive = true;
    const load = () =>
      void loadLinkPreview(url).then(() => {
        if (alive) loaded();
      });
    const target = el.current;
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
  }, [url, el]);
  return url ? (settledLinkPreview(url)?.title ?? null) : null;
}
