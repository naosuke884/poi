import { Dynamic, type JSX } from "@solidjs/web";
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  omit,
  Show,
  useContext,
} from "solid-js";

import { useMediaQuery } from "@/lib/use-media-query";

import { sourceOffsetAtPoint } from "../../../-lib/markdown/markdown-source-offset";
import { taskItemStart } from "../../../-lib/markdown/markdown-task-toggle";
import type { MdNode } from "../../../-lib/markdown/markdown-tree";
import {
  BOARD_MARKDOWN_PASSES,
  boardMarkdownTree,
  TOUCH_BOARD_MARKDOWN_PASSES,
} from "../../../-lib/markdown/pipeline";
import { useLinkTitle } from "../../../-lib/use-link-title";

import classes from "./MarkdownView.module.css";

type ToggleTask = (itemStart: number, checked: boolean) => void;

/**
 * チェックボックスを押したときの行き先 (MarkdownView の onToggleTask)。null なら押せない。
 * 部品の props で渡さないのは、表示を作り直すのを content が変わったときだけにするため。
 * 値ではなく読み出す関数を渡すのは、文脈の値が最初に一度しか読まれないため (後から押せる・押せないが変わっても追う)
 */
const ToggleTaskContext = createContext<Accessor<ToggleTask | null>>(() => null);

/**
 * GFM のチェックボックス (- [ ] / - [x])。input は HTML が無効なのでこれにしか出てこない。
 * 名前が無いと読み上げで何のチェックか分からないので「完了」と名付け、チェックの有無で済んだかどうかを伝える
 */
function TaskCheckbox(props: JSX.InputHTMLAttributes<HTMLInputElement>) {
  const onToggle = useContext(ToggleTaskContext);
  return (
    <input
      {...props}
      disabled={onToggle() ? false : props.disabled}
      aria-label="完了"
      onChange={(e) => {
        const toggle = onToggle();
        if (!toggle) return;
        const checked = e.currentTarget.checked;
        // 押した後の見た目は元テキストから決める (書き換えられなかったら戻す)。書き換えられたときは
        // 表示ごと作り直されるので、この要素はすぐ消える
        e.currentTarget.checked = props.checked === true;
        const start = taskItemStart(e.currentTarget);
        if (start !== null) toggle(start, checked);
      }}
    />
  );
}

/**
 * 本文のリンク。別タブで開く (tel: の電話番号は、開くページが無いのでそのまま)。
 * URL だけのリンク (shortenLinkLabels が data-link-label を付けたもの) は、
 * 行き先のページの題名が取れたら、縮めた URL の代わりに題名を見せる (取れるまでと取れなかったときは縮めた URL)。
 * カードにして本文の下に並べないのは、どのリンクの題名かが離れて分かりにくく、リンクの多いメモでは本文より長くなるため
 */
function BoardLink(props: JSX.AnchorHTMLAttributes<HTMLAnchorElement>) {
  let anchor: HTMLAnchorElement | undefined;
  const title = useLinkTitle(
    () => {
      const href = typeof props.href === "string" ? props.href : "";
      return "data-link-label" in props && /^https?:/i.test(href) ? href : null;
    },
    () => anchor,
  );
  const attrs = omit(props, "children");
  const tel = () => typeof props.href === "string" && props.href.startsWith("tel:");
  return (
    <a
      ref={anchor}
      {...attrs}
      target={tel() ? undefined : "_blank"}
      rel={tel() ? undefined : "noopener noreferrer"}
    >
      <Show when={title()} fallback={props.children}>
        {(t) => <span data-link-title="">{t()}</span>}
      </Show>
    </a>
  );
}

/** 表示の要素の木を Solid の要素にする。リンクとチェックボックスは板の部品にする */
function renderNode(node: MdNode): JSX.Element {
  if (node.type === "text") return node.value;
  const children = node.children.map(renderNode);
  if (node.tag === "a") return <BoardLink {...node.attrs}>{children}</BoardLink>;
  if (node.tag === "input") return <TaskCheckbox {...node.attrs} />;
  return (
    <Dynamic component={node.tag} {...node.attrs}>
      {children}
    </Dynamic>
  );
}

/**
 * Markdown の解析と描画 (pipeline.ts の boardMarkdownTree を Solid の要素にする)。content が変わったときだけ解析し直す
 * (issue #114): 板は 1 文字の入力ごとに sections を書き換えるので、そのたびに編集していないセクションまで
 * 全部解析し直すと、セクションが多いときに入力が重くなる。
 * 解析し直すと中の要素はすべて作り直す (リンクの題名の取得はそれを前提に、作ったときの URL だけを見る)
 */
function MarkdownBody(props: { content: string }) {
  let root: HTMLDivElement | undefined;
  // props.content を直に読むと、文字列ではなくセクションのオブジェクトの入れ替わりを追ってしまう (保存のたびに
  // 全セクションが新しいオブジェクトになる)。文字列の memo を挟み、同じ文字列なら下の解析まで届かせない
  const content = createMemo(() => props.content);
  // 画面の幅で分けないのは、幅の広いタブレットでも電話をかけられ、幅の狭い PC の窓ではかけられないため
  // memo で包むのは、useMediaQuery が同じ値でも知らせる (描いた直後にも一度知らせる) ので、そのたびに解析し直さないため
  const touch = createMemo(useMediaQuery("(hover: none) and (pointer: coarse)"));
  const view = createMemo(() =>
    boardMarkdownTree(
      content(),
      touch() ? TOUCH_BOARD_MARKDOWN_PASSES : BOARD_MARKDOWN_PASSES,
    ).children.map(renderNode),
  );
  // 作り直すと、そこにあったフォーカスが body に落ちる (キーボードでチェックボックスを押すと、押した後に
  // 続けて操作できなくなる)。作り直す前 (画面を書き換える前) に何番目のチェックボックスにあったかを読んでおき、
  // 作り直した同じ位置のものへ戻す。項目の数と順番は押しても変わらない
  createEffect(
    () => {
      view();
      const active = document.activeElement;
      if (!root || !(active instanceof HTMLInputElement) || !root.contains(active)) return -1;
      return [...root.querySelectorAll("input")].indexOf(active);
    },
    (index) => {
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (index < 0 || !lost) return;
      root?.querySelectorAll("input")[index]?.focus({ preventScroll: true });
    },
  );
  return (
    <div ref={root} class={classes.root}>
      {view()}
    </div>
  );
}

/** 空でない選択範囲が el に掛かっているか */
function selectionIntersects(el: Element): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return false;
  for (let i = 0; i < sel.rangeCount; i++) {
    if (sel.getRangeAt(i).intersectsNode(el)) return true;
  }
  return false;
}

/**
 * セクションの Markdown レンダリング表示 (編集していないセクション用)。
 * - GFM (表・コード・裸の URL の自動リンクなど) 対応。markdown-parser.ts で外した記法は無効 (文字のまま表示)。
 *   改行 1 つはそのまま改行として扱う (メモなので。markdown-tree.ts)
 * - HTML は構文ごと無効 (文字のまま表示) なので sanitize は不要
 * - ブロックの間の余白はエディタと同じく元テキストの空行のぶんだけ (addBlankLines。切り替えで高さが変わらないように)
 * - 見出しの 1 行目は、エディタで見える記号 (`## `) の幅だけ右を空けて折り返す (addHeadingMarks。
 *   狭い画面で長い見出しの行の数が表示と編集で変わらないように)
 * - リンクは別タブで開く (同じタブで開くと編集中の板から離れてしまうため)
 * - タッチ操作の端末では、電話番号を tel: のリンクにする (linkPhoneNumbers)
 * - URL のリンクはドメインと縮めたパスで見せ、必ず 1 行に収める (shortenLinkLabels。長い URL が何行にも折り返して
 *   メモが読みにくくなるため)。エディタではソースのまま折り返すので、長い URL があると表示と編集で高さが変わる。
 *   行き先のページの題名が取れたら、題名に置き換える (BoardLink)
 * - onToggleTask があればチェックボックスを押せる (編集には切り替えない)。押した項目の位置と押した後の状態を渡す
 * - onEdit があれば編集に切り替えられる: クリック、または Tab でフォーカスして Enter。
 *   クリックしたときはその場所に対応する元テキストの位置を渡す (src/routes/board/-lib/markdown/markdown-source-offset.ts。
 *   対応が取れなければ末尾)。Enter のときは末尾。
 *   role は button ではなく group: button の中身は読み上げで 1 つのボタン名にまとめられ、中のリンクが
 *   スクリーンリーダーから見えなくなる (操作できる要素の入れ子。axe の nested-interactive)
 *   ドラッグで文字を選択しただけのときは切り替えない (このセクションに掛かる選択が残っている click は無視。
 *   編集中のエディタの選択は mousedown を止めるので残るが、それは別のセクションなので切り替える)
 * - onNavigate があれば、フォーカス中の ↑↓ で隣のセクションへ移れる (Esc で編集をやめた後のキーボード操作)。
 *   移れたとき (true) だけ既定の動き (ページのスクロール) を止める
 * - 他のセクションのエディタ (CodeMirror) が編集中のときは mousedown でそれを blur させない (blur で先に
 *   レイアウトが変わるとクリック位置がずれるため。フォーカスの移動は onEdit 側が行う)。
 *   編集中のものが無ければ止めない (文字の選択ができるように)
 * - ref は外側の要素
 */
export function MarkdownView(props: {
  content: string;
  /** 編集に切り替える。pos はカーソルを置く元テキストの位置 */
  onEdit?: (pos: number) => void;
  /** チェックボックスを押した。itemStart はその項目の元テキストの位置、checked は押した後の状態 */
  onToggleTask?: (itemStart: number, checked: boolean) => void;
  /** ↑ (-1) / ↓ (1) で隣のセクションへフォーカスを移す。移れたら true */
  onNavigate?: (dir: -1 | 1) => boolean;
  "aria-label"?: string;
  ref?: (el: HTMLDivElement) => void;
}) {
  const editable = () => props.onEdit !== undefined;
  const onToggleTask = () => props.onToggleTask ?? null;
  // ハンドラは常に付けておき、編集できないときは中で何もしない (付け外しは描いた後に追わないため)
  return (
    // ハンドラが働くのは編集できるとき (role="group") だけだが、条件付きの role は規則からは見えない
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={props.ref}
      class={editable() ? classes.editable : undefined}
      role={editable() ? "group" : undefined}
      tabindex={editable() ? 0 : undefined}
      aria-label={
        editable() && props["aria-label"]
          ? `${props["aria-label"]} (Enter で編集)`
          : props["aria-label"]
      }
      onClick={(e) => {
        const onEdit = props.onEdit;
        if (!onEdit) return;
        // リンクとチェックボックスのクリックはそれぞれに任せる。文字を選択しただけなら編集に切り替えない
        if ((e.target as HTMLElement).closest("a, input")) return;
        if (selectionIntersects(e.currentTarget)) return;
        onEdit(
          sourceOffsetAtPoint(e.currentTarget, e.clientX, e.clientY, props.content) ??
            props.content.length,
        );
      }}
      onKeyDown={(e) => {
        const onEdit = props.onEdit;
        if (!onEdit) return;
        // 中のリンクにフォーカスがあるときは何もしない (リンクの操作に任せる)。
        // チェックボックスは ↑↓ を使わないので、そこからも隣のセクションへ移れるようにする
        // (止めると、チェックボックスのあるセクションでキーボードの移動が引っかかる)
        const self = e.target === e.currentTarget;
        const fromCheckbox = (e.target as HTMLElement).matches('input[type="checkbox"]');
        const onNavigate = props.onNavigate;
        if (self && e.key === "Enter") {
          e.preventDefault();
          onEdit(props.content.length);
        } else if (
          (self || fromCheckbox) &&
          onNavigate &&
          (e.key === "ArrowUp" || e.key === "ArrowDown")
        ) {
          if (onNavigate(e.key === "ArrowUp" ? -1 : 1)) e.preventDefault();
        }
      }}
      onMouseDown={(e) => {
        if (!editable()) return;
        if (document.activeElement?.closest(".cm-content")) e.preventDefault();
      }}
    >
      <ToggleTaskContext value={onToggleTask}>
        <MarkdownBody content={props.content} />
      </ToggleTaskContext>
    </div>
  );
}
