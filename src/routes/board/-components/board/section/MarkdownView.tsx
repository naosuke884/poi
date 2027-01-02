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
 * 部品の props で渡さないのは、表示を作り直すのを content が変わったときだけにするため。
 * 値ではなく読み出す関数を渡すのは、文脈の値が最初に一度しか読まれないため (後から押せる・押せないが変わっても追う)
 */
const ToggleTaskContext = createContext<Accessor<ToggleTask | null>>(() => null);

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
        // 押した見た目のままにしないのは、書き換えられなかったときに元テキストと食い違うため
        e.currentTarget.checked = props.checked === true;
        const start = taskItemStart(e.currentTarget);
        if (start !== null) toggle(start, checked);
      }}
    />
  );
}

/**
 * 同じタブで開かないのは、編集中の板から離れてしまうため。tel: を別タブで開かないのは、開くページが無いため。
 * 題名をカードにして本文の下に並べないのは、どのリンクの題名かが離れて分かりにくく、リンクの多いメモでは本文より長くなるため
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
 * sections を書き換えるたびに解析し直さないのは、板は 1 文字の入力ごとに sections を書き換えるので、
 * セクションが多いときに入力が重くなるため (issue #114)
 */
function MarkdownBody(props: { content: string }) {
  let root: HTMLDivElement | undefined;
  // props.content を直に読まないのは、保存のたびに全セクションが新しいオブジェクトになり、その入れ替わりを追ってしまうため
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

function selectionIntersects(el: Element): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return false;
  for (let i = 0; i < sel.rangeCount; i++) {
    if (sel.getRangeAt(i).intersectsNode(el)) return true;
  }
  return false;
}

/**
 * sanitize しないのは、HTML は構文ごと無効 (文字のまま表示) なため。
 * role を button にしないのは、button の中身は読み上げで 1 つのボタン名にまとめられ、中のリンクが
 * スクリーンリーダーから見えなくなるため (操作できる要素の入れ子。axe の nested-interactive)
 */
export function MarkdownView(props: {
  content: string;
  onEdit?: (pos: number) => void;
  onToggleTask?: (itemStart: number, checked: boolean) => void;
  onNavigate?: (dir: -1 | 1) => boolean;
  "aria-label"?: string;
  ref?: (el: HTMLDivElement) => void;
}) {
  const editable = () => props.onEdit !== undefined;
  const onToggleTask = () => props.onToggleTask ?? null;
  // 編集できるときだけハンドラを付けないのは、付け外しは描いた後に追わないため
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
        // チェックボックスからの ↑↓ を止めないのは、チェックボックスのあるセクションでキーボードの移動が引っかかるため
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
        // 編集中のエディタが無いときまで止めないのは、文字を選択できなくなるため。あるときに blur させないのは、
        // 先にレイアウトが変わるとクリックの位置がずれるため
        if (document.activeElement?.closest(".cm-content")) e.preventDefault();
      }}
    >
      <ToggleTaskContext value={onToggleTask}>
        <MarkdownBody content={props.content} />
      </ToggleTaskContext>
    </div>
  );
}
