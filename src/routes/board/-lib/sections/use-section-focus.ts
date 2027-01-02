import { flush } from "solid-js";

import type { SectionEditorHandle } from "../../-components/board/section/SectionEditor";
import type { EditableSection } from "../data/board";
import type { CursorPlace, EditAnchor } from "../editor/section-editor-view";
import { clientTopAtSourceOffset } from "../markdown/markdown-source-offset";
import { viewportInsets } from "../viewport";
import type { Latest } from "./use-board-sections";

export function useSectionFocus(options: {
  latestRef: Latest<EditableSection[]>;
  setEditingKey: (key: string | null) => void;
}) {
  const { latestRef, setEditingKey } = options;
  const editors = new Map<string, SectionEditorHandle>();
  const views = new Map<string, HTMLDivElement>();
  const boxes = new Map<string, HTMLDivElement>();

  const viewTopAt = (key: string, pos: number) => {
    const view = views.get(key);
    const content = latestRef.current.find((s) => s.key === key)?.content;
    if (!view || content === undefined) return null;
    return clientTopAtSourceOffset(view, content, pos);
  };
  const focus = (key: string, pos: number, place?: CursorPlace) => {
    const at = place ?? (editors.has(key) ? undefined : viewTopAt(key, pos));
    setEditingKey(key);
    flush();
    editors.get(key)?.focus(pos, at);
  };
  // 一気にスクロールしないのは、どこに足されたのか分からないため。カーソルへのスクロール (CodeMirror) に
  // 任せないのは、カーソルの行と下 3 行ぶんしか見ないので書式のツールバーが画面の下端や追加ボタンの裏に掛かる
  // うえ、一気に動くため。scrollIntoView を使わないのは、キーボードで隠れた下端 (visual viewport の外) を知らないため
  const reveal = (key: string) => {
    flush();
    const box = boxes.get(key);
    if (!box) return;
    const behavior = scrollBehavior();
    refitWhileSettling(box, behavior);
    const delta = overflowOf(box) ?? box.getBoundingClientRect().top - bandOf(box).top;
    if (delta !== 0) window.scrollTo({ top: window.scrollY + delta, behavior });
  };

  // フォーカスでスクロールさせないのは、代わりにカードの上の行ごと見えるよう外枠を合わせるため
  const focusView = (key: string) => {
    flush();
    views.get(key)?.focus({ preventScroll: true });
    boxes.get(key)?.scrollIntoView({ block: "nearest" });
  };
  // その場で測らないのは、CodeMirror の blur の知らせがエディタへの書き込み (SectionEditor の effect の中の
  // dispatch) に乗って届くことがあり、そこでは flush() が効かず、表示に戻る前の DOM を測ってしまうため
  const keepAnchor = (key: string, anchor: EditAnchor) => {
    queueMicrotask(() => {
      flush();
      const view = views.get(key);
      const content = latestRef.current.find((s) => s.key === key)?.content;
      if (!view || content === undefined) return;
      const top = clientTopAtSourceOffset(view, content, anchor.pos);
      if (top !== null) window.scrollBy(0, top - anchor.top);
    });
  };

  return { editors, views, boxes, focus, focusView, keepAnchor, reveal };
}

function bandOf(box: HTMLElement): { top: number; bottom: number } {
  const style = getComputedStyle(box);
  const insets = viewportInsets();
  return {
    top: Math.max(Number.parseFloat(style.scrollMarginTop) || 0, insets.top),
    bottom: window.innerHeight - insets.bottom - (Number.parseFloat(style.scrollMarginBottom) || 0),
  };
}

function overflowOf(box: HTMLElement): number | null {
  const { top, bottom } = bandOf(box);
  const rect = box.getBoundingClientRect();
  if (rect.height > bottom - top) return null;
  if (rect.bottom > bottom) return rect.bottom - bottom;
  if (rect.top < top) return rect.top - top;
  return 0;
}

// prefers-reduced-motion: reduce のときも smooth を渡さないのは、window.scrollTo の smooth はこの設定を見ないブラウザがあるため。
// "auto" にしないのは、html に scroll-behavior: smooth が付くと一気に動かなくなるため
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

const SETTLE_MS = 1000;

// 次のフレームで収め直さないのは、CodeMirror のスクロールは次のフレームの計測で行われ、先に動かすとそれに
// 打ち消されるため。指やホイールでスクロールし始めた後も収め直さないのは、読もうとしている場所を引き戻すため (#137)
function refitWhileSettling(box: HTMLElement, behavior: ScrollBehavior) {
  const vv = window.visualViewport;
  const refit = () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const overflow = box.isConnected ? overflowOf(box) : null;
        if (overflow) window.scrollTo({ top: window.scrollY + overflow, behavior });
      }),
    );
  const stop = () => {
    clearTimeout(timer);
    vv?.removeEventListener("resize", refit);
    box.removeEventListener("input", refit);
    window.removeEventListener("touchmove", stop);
    window.removeEventListener("wheel", stop);
  };
  const timer = setTimeout(stop, SETTLE_MS);
  vv?.addEventListener("resize", refit);
  box.addEventListener("input", refit);
  window.addEventListener("touchmove", stop, { passive: true });
  window.addEventListener("wheel", stop, { passive: true });
}
