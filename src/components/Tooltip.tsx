import { type JSX, Portal } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createUniqueId, onSettled, Show } from "solid-js";

import classes from "./Tooltip.module.css";

const VIEWPORT_PADDING = 8;
const GAP = 5;
const GAP_WITH_ARROW = GAP + 2;
const ARROW_SIZE = 4;

export type TooltipTrigger = {
  ref: (el: HTMLElement) => void;
  onPointerEnter: (e: PointerEvent) => void;
  onPointerLeave: (e: PointerEvent) => void;
  onFocusIn: (e: FocusEvent) => void;
  onFocusOut: (e: FocusEvent) => void;
};

type Placement = { top: number; left: number; side: "top" | "bottom"; arrowLeft: number };

// 入力欄への打ち込み (Enter を含む) をキーボードでの移動に数えないのは、スマホのソフトキーボードもキーを送るので、
// タップで開いた入力欄で Enter を押して閉じたときに、戻ったボタンにツールチップが残るため。
// ウィンドウからフォーカスが外れたときに戻さないのは、別のアプリから戻ってきたときにブラウザがボタンへフォーカスを
// 戻し直し、タッチの画面にツールチップが出るため
let lastInputWasPointer = false;
const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable);
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => (lastInputWasPointer = true), true);
  document.addEventListener(
    "keydown",
    (e) => {
      if (typeof e.key !== "string") return;
      const navigation = e.key === "Tab" || e.key === "Escape" || e.key.startsWith("Arrow");
      if (navigation || !isEditable(e.target)) lastInputWasPointer = false;
    },
    true,
  );
}

// 包む要素を足さないのは、カードの上の行やヘッダーの並び (flex の gap) に余計な要素が入って位置がずれるため。
// 対象の隣に描かず body へのポータルに出すのは、対象の親の overflow (横にスクロールする書式のツールバーなど) で切れ、
// 固定のヘッダー (z-index 100) や右下のボタン (200) の下に隠れるため。
// aria-describedby を付けないのは、中身は aria-label の短縮形なので、同じことを 2 回読むため。
// タッチで出さないのは、タップで出たものが残って邪魔になるため
export function Tooltip(props: {
  label: string;
  withArrow?: boolean;
  opened?: boolean;
  disabled?: boolean;
  offset?: number;
  children: (trigger: TooltipTrigger) => JSX.Element;
}) {
  const id = createUniqueId();
  let triggerEl: HTMLElement | undefined;
  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  const [dismissed, setDismissed] = createSignal(false);

  const visible = createMemo(
    () => !props.disabled && (props.opened ?? ((hovered() || focused()) && !dismissed())),
  );

  createEffect(
    () => visible() && props.opened === undefined,
    (dismissable) => {
      if (!dismissable) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setDismissed(true);
      };
      document.addEventListener("keydown", onKeyDown);
      return () => document.removeEventListener("keydown", onKeyDown);
    },
  );

  const trigger: TooltipTrigger = {
    ref: (el) => {
      triggerEl = el;
    },
    onPointerEnter: (e) => {
      if (e.pointerType !== "mouse") return;
      setDismissed(false);
      setHovered(true);
    },
    onPointerLeave: () => setHovered(false),
    onFocusIn: (e) => {
      // :focus-visible だけで決めないのは、操作の結果としてスクリプトがフォーカスを戻したとき (ポップオーバーを
      // 閉じてボタンへ戻すなど) も :focus-visible になり、タッチの画面にツールチップが出たまま残るため
      if (lastInputWasPointer || !(e.target as Element).matches(":focus-visible")) return;
      setDismissed(false);
      setFocused(true);
    },
    onFocusOut: () => setFocused(false),
  };

  return (
    <>
      {props.children(trigger)}
      <Show when={visible()}>
        <Portal>
          <Tip
            id={id}
            label={props.label}
            withArrow={props.withArrow ?? false}
            gap={props.offset ?? (props.withArrow ? GAP_WITH_ARROW : GAP)}
            trigger={() => triggerEl}
          />
        </Portal>
      </Show>
    </>
  );
}

function Tip(props: {
  id: string;
  label: string;
  withArrow: boolean;
  gap: number;
  trigger: () => HTMLElement | undefined;
}) {
  let tip!: HTMLDivElement;
  const [placement, setPlacement] = createSignal<Placement | null>(null);
  const place = () => {
    const trigger = props.trigger();
    if (!trigger) return;
    setPlacement(computePlacement(trigger, tip, props.gap));
  };
  onSettled(() => {
    place();
    // capture で聞かないと、内側のスクロール領域のスクロールを拾えない
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });
  createEffect(
    () => [props.label, props.withArrow, props.gap],
    () => place(),
    { defer: true },
  );

  return (
    <div
      ref={tip}
      id={props.id}
      role="tooltip"
      class={classes.tooltip}
      data-side={placement()?.side}
      style={
        placement()
          ? { top: `${placement()?.top}px`, left: `${placement()?.left}px` }
          : { top: "0px", left: "0px", visibility: "hidden" }
      }
    >
      {props.label}
      <Show when={props.withArrow && placement()}>
        {(p) => <span class={classes.arrow} style={{ left: `${p().arrowLeft}px` }} />}
      </Show>
    </div>
  );
}

function computePlacement(trigger: HTMLElement, tip: HTMLElement, gap: number): Placement {
  const t = trigger.getBoundingClientRect();
  // offsetWidth にしないのは、整数に丸めるので、中央に置くと端数の分ずれるため
  const { width, height } = tip.getBoundingClientRect();
  const centerX = t.left + t.width / 2;
  const above = t.top - gap - height;
  const side = above < 0 ? "bottom" : "top";
  const top = side === "top" ? above : t.bottom + gap;
  const maxLeft = document.documentElement.clientWidth - VIEWPORT_PADDING - width;
  const left = Math.max(VIEWPORT_PADDING, Math.min(centerX - width / 2, maxLeft));
  // 半ピクセル単位に揃えないと、回した正方形の縁がにじむ
  const arrowLeft = Math.max(
    ARROW_SIZE,
    Math.min(Math.round((centerX - left - ARROW_SIZE / 2) * 2) / 2, width - ARROW_SIZE * 2),
  );
  // ページ座標で position: absolute に置く。fixed にしないのは、別の層に描かれて矢印の縁のにじみ方が変わるため
  return { top: top + window.scrollY, left: left + window.scrollX, side, arrowLeft };
}
