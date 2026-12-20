import { flush } from "solid-js";

import type { SectionEditorHandle } from "../../-components/board/section/SectionEditor";
import type { EditableSection } from "../data/board";
import type { CursorPlace, EditAnchor } from "../editor/section-editor-view";
import { clientTopAtSourceOffset } from "../markdown/markdown-source-offset";
import { viewportInsets } from "../viewport";
import type { Latest } from "./use-board-sections";

/**
 * Board のフォーカスとスクロールの調整。
 * 各セクションのエディタ / Markdown 表示 / 外枠の DOM を key で控える (描いている間だけ。SectionRow が登録する)。
 * 書き込み (編集中のセクションや板の内容) の後にフォーカスやスクロールを動かす操作は、書いたものを
 * 画面に反映 (flush) してから行う (反映するまで、移る先の要素がまだ無い・古いことがある)。
 * そのため呼ぶ側は、先に書き込みを済ませてから呼ぶ
 */
export function useSectionFocus(options: {
  latestRef: Latest<EditableSection[]>;
  setEditingKey: (key: string | null) => void;
}) {
  const { latestRef, setEditingKey } = options;
  // key → エディタのハンドル。↑↓ などの後にカーソルを移すのに使う
  const editors = new Map<string, SectionEditorHandle>();
  // key → Markdown 表示の要素。フォーカスを移す先と、編集との切り替えでスクロールを合わせる基準
  const views = new Map<string, HTMLDivElement>();
  // key → セクションの外枠 (カードの上の行を含む。スクロール位置を合わせる対象)
  const boxes = new Map<string, HTMLDivElement>();

  // 編集に入る前に、そのカーソル位置が Markdown 表示のどの高さに描かれているか (client 座標の上端)。
  // 表示とエディタでは同じ内容でも高さが変わるので、切り替えた後にこの高さへ戻す (#45)。
  // 表示が無い (空 / これから作るセクション) なら合わせる先が無いので null
  const viewTopAt = (key: string, pos: number) => {
    const view = views.get(key);
    const content = latestRef.current.find((s) => s.key === key)?.content;
    if (!view || content === undefined) return null;
    return clientTopAtSourceOffset(view, content, pos);
  };
  /**
   * key のセクションを編集中にして、カーソルを pos に置く。先に書いた板の内容 (取り消しなど) も
   * エディタに反映してから置くので、pos は新しい内容に対するもの。
   * place を渡さないときは、切り替える前に同じ場所が描かれていた高さ (= 見ていた位置) を保つ。
   * エディタの中の ↑↓ で隣のセクションへ移るときがこれ (移動先は隣なので、動かさないほうが続けて書きやすい)
   */
  const focus = (key: string, pos: number, place?: CursorPlace) => {
    const at = place ?? (editors.has(key) ? undefined : viewTopAt(key, pos));
    setEditingKey(key);
    flush();
    editors.get(key)?.focus(pos, at);
  };
  // 追加ボタンで作ったセクションのカード全体が、貼り付いたヘッダー・絞り込みの行の下から、右下の追加ボタン
  // (狭い画面) とソフトキーボードの上までに収まるよう、最小限だけ滑らかにスクロールする (一気に飛ぶと、どこに
  // 足されたのか分からない)。収まっていれば動かさない。
  // カーソルへのスクロール (CodeMirror) には任せない: カーソルの行と下 3 行ぶんしか見ないので書式のツールバーが
  // 画面の下端や追加ボタンの裏に掛かるうえ、一気に動く。カーソルは "none" で置いてスクロールさせない。
  // scrollIntoView も使わない: キーボードで隠れた下端 (visual viewport の外) を知らないため。
  // 編集を始めた描画 (書式のツールバーが現れる) を反映してから測る
  const reveal = (key: string) => {
    flush();
    const box = boxes.get(key);
    if (!box) return;
    const behavior = scrollBehavior();
    refitWhileSettling(box, behavior);
    // 画面に収まらないほど低い画面なら、カーソルのある冒頭を上端に出す
    const delta = overflowOf(box) ?? box.getBoundingClientRect().top - bandOf(box).top;
    if (delta !== 0) window.scrollTo({ top: window.scrollY + delta, behavior });
  };

  /**
   * セクションの Markdown 表示にフォーカスを移す。カーソルへの自動スクロールの代わりに、
   * カードの上の行ごと見えるよう外枠を最小限だけスクロールする。
   * 編集をやめる・消すなどの書き込みの後に呼んでよい (反映してから移す)。
   * 空のセクションは Markdown 表示が無いので何もしない
   */
  const focusView = (key: string) => {
    flush();
    views.get(key)?.focus({ preventScroll: true });
    boxes.get(key)?.scrollIntoView({ block: "nearest" });
  };
  /**
   * 編集をやめて Markdown 表示に戻ったら、カーソルのあった場所が画面上の同じ高さに残るようにスクロールする。
   * 同じ内容でもソースのまま (エディタ) とレンダリング後 (表示) では高さが違うので、何もしないと
   * 見ていた場所が上下にずれる (文字の大きいスマホでは特に大きくずれる。#45)。
   * 編集をやめる書き込みの後に呼ぶ (反映して表示に戻してから測る)。
   * Esc で抜けるときは使わない (focusView がカードの上の行ごと見えるように合わせる)。
   * 測るのは今の処理を終えてから: CodeMirror の blur の知らせは、エディタへの書き込み (SectionEditor の effect の中の
   * dispatch) に乗って届くことがあり、そこでは flush() が効かない (反映の途中なので、表示に戻る前の DOM を測ってしまう)
   */
  const keepAnchor = (key: string, anchor: EditAnchor) => {
    queueMicrotask(() => {
      flush();
      const view = views.get(key);
      const content = latestRef.current.find((s) => s.key === key)?.content;
      if (!view || content === undefined) return; // 空になった: 合わせる先が無い
      const top = clientTopAtSourceOffset(view, content, anchor.pos);
      if (top !== null) window.scrollBy(0, top - anchor.top);
    });
  };

  return { editors, views, boxes, focus, focusView, keepAnchor, reveal };
}

/**
 * カードを収めたい範囲 (client 座標の上端と下端)。上下の余白は外枠の scroll-margin (SectionRow.module.css) を
 * そのまま読む (CSS 変数の calc をここで解かない)
 */
function bandOf(box: HTMLElement): { top: number; bottom: number } {
  const style = getComputedStyle(box);
  const insets = viewportInsets();
  return {
    top: Math.max(Number.parseFloat(style.scrollMarginTop) || 0, insets.top),
    bottom: window.innerHeight - insets.bottom - (Number.parseFloat(style.scrollMarginBottom) || 0),
  };
}

/** カードを画面に収めるのに要るスクロール量 (下へ正)。収まっていれば 0、画面に収まらないほど長ければ null */
function overflowOf(box: HTMLElement): number | null {
  const { top, bottom } = bandOf(box);
  const rect = box.getBoundingClientRect();
  if (rect.height > bottom - top) return null;
  if (rect.bottom > bottom) return rect.bottom - bottom;
  if (rect.top < top) return rect.top - top;
  return 0;
}

/**
 * 滑らかに動かすか。動きを減らす設定 (prefers-reduced-motion: reduce) なら一気に動かす
 * (window.scrollTo の smooth はこの設定を見ないブラウザがある)。
 * "auto" ではなく "instant": html に scroll-behavior: smooth が付いても一気に動くように
 */
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

// 追加したカードを収め直す間 (ms)。ソフトキーボードが開ききるまでの目安
const SETTLE_MS = 1000;

/**
 * 滑らかなスクロールの途中で、カーソルへの一気のスクロールに止められたら、カードをもう一度収める。
 * 止めるのは 2 つ: ソフトキーボードが開いて画面 (visual viewport) が縮んだとき (押してすぐはまだ開いていない。
 * SectionEditor がカーソルの行を見えるところへ戻す) と、動いている途中で書き始めたとき (CodeMirror が
 * カーソルへスクロールする)。どちらもカーソルの行しか見ないので、書式のツールバーがキーボードや追加ボタンの裏に残る。
 * CodeMirror のスクロールは次のフレームの計測で行われるので、さらに次のフレームまで待つ
 * (先に動かすと、その計測のスクロールに打ち消される)。
 * 指やホイールでスクロールし始めたらやめる (読もうとしている場所を引き戻さないように。#137)
 */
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
