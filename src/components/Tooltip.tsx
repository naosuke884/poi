import { type JSX, Portal } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createUniqueId, onSettled, Show } from "solid-js";

import classes from "./Tooltip.module.css";

// 画面端からこれ以上は寄せない (はみ出す分は内側へずらす)
const VIEWPORT_PADDING = 8;
// 吹き出しと対象の間。矢印がある分だけ (一辺 4px の正方形を 45 度回した半分) 離す
const GAP = 5;
const GAP_WITH_ARROW = GAP + 2;
const ARROW_SIZE = 4;

/**
 * 対象 (ボタンなど) に付ける ref とイベント。子に渡す関数がこれを受け取り、対象の要素にそのまま広げる
 * (`{(trigger) => <IconButton {...trigger} … />}`)。対象が自分の ref も持つときは ref={[trigger.ref, 自分の ref]} にする
 */
export type TooltipTrigger = {
  ref: (el: HTMLElement) => void;
  onPointerEnter: (e: PointerEvent) => void;
  onPointerLeave: (e: PointerEvent) => void;
  onFocusIn: (e: FocusEvent) => void;
  onFocusOut: (e: FocusEvent) => void;
};

type Placement = { top: number; left: number; side: "top" | "bottom"; arrowLeft: number };

/**
 * ボタンなどにマウスを載せたとき (とキーボードでフォーカスしたとき) に出す短い説明。
 * 子は対象を描く関数で、受け取った TooltipTrigger を対象の要素 (DOM 要素か、それらを渡す部品) に広げる。
 * 包む要素を足さないのは、カードの上の行やヘッダーの並び (flex の gap) に余計な要素が入って位置がずれるため。
 *
 * - 上に出し、上に入らなければ下へ (ヘッダーの中など)。左右は画面からはみ出さないようずらす
 * - body へのポータルに出す: 対象の親の overflow (横にスクロールする書式のツールバーなど) で切れないように、
 *   また固定のヘッダー (z-index 100) や右下のボタン (200) より上に重なるように
 * - 読み上げの名前にはしない (読み上げ側は aria-label を使い、ツールチップは読まない)。
 *   aria-describedby も付けない: 中身は aria-label の短縮形なので、付けると同じことを 2 回読む
 * - マウス (pointerType が mouse) でだけ出す。タッチではタップで出たものが残って邪魔になる。
 *   フォーカスはキーボード操作 (:focus-visible で、最後の操作がキーボード) のときだけ (クリックしたボタンや、タップの後に
 *   スクリプトがフォーカスを戻したボタンに出しっぱなしにならないように)
 * - Esc で閉じる (次に載せる / フォーカスするまで出さない)
 * opened を渡すとその間は常に出す (押した結果を見せるとき)。disabled は出さない。
 * offset は対象との間 (既定は矢印ありで 7px、なしで 5px)
 */
// 最後の操作がポインタ (マウス・タッチ・ペン) か、キーボードでの移動か。ページ全体で 1 つ (捕捉で、どの要素の操作も拾う)。
// 入力欄への打ち込み (Enter を含む) はキーボードでの移動に数えない: スマホのソフトキーボードもキーを送るので、
// タップで開いた入力欄で Enter を押して閉じたときに、戻ったボタンにツールチップが残る。
// ウィンドウからフォーカスが外れたときには戻さない: 戻すと、別のアプリから戻ってきたときにブラウザがボタンへフォーカスを
// 戻し直し、タッチの画面にツールチップが出る (アドレスバーから Tab で入ったときは、次のキー操作から出る)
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
      // key の無い keydown (自動入力の候補を選んだときなど) もある
      if (typeof e.key !== "string") return;
      const navigation = e.key === "Tab" || e.key === "Escape" || e.key.startsWith("Arrow");
      if (navigation || !isEditable(e.target)) lastInputWasPointer = false;
    },
    true,
  );
}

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
      // 子の中の要素にフォーカスが来たとき (子がボタンでなく、中にフォーカスできる要素を持つとき) も出すので、来た要素で見る。
      // 最後の操作がタップやクリックなら出さない: 操作の結果としてスクリプトがフォーカスを戻したとき (ポップオーバーを
      // 閉じてボタンへ戻すなど) も :focus-visible になり、タッチの画面にツールチップが出たまま残る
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

/** 出ている間の吹き出し。出るたびに作り直し、描いてから位置を測る */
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
    // 出ている間にスクロール / リサイズしたら付いていく (内側のスクロール領域も拾うため capture で聞く)
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });
  // 出ている間に中身や間隔が変わったら測り直す (最初の 1 回は上の onSettled が測る)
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
      // 位置が決まるまで (最初の 1 回の計測) は見せない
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
  // offsetWidth は整数に丸めるので、中央に置くと端数の分ずれる
  const { width, height } = tip.getBoundingClientRect();
  const centerX = t.left + t.width / 2;
  const above = t.top - gap - height;
  const side = above < 0 ? "bottom" : "top";
  const top = side === "top" ? above : t.bottom + gap;
  const maxLeft = document.documentElement.clientWidth - VIEWPORT_PADDING - width;
  const left = Math.max(VIEWPORT_PADDING, Math.min(centerX - width / 2, maxLeft));
  // 吹き出しをずらしても矢印は対象の中央を指す (角の丸みにはかからないよう内側にとどめる)
  // (半ピクセル単位に揃えて、回した正方形の縁がにじまないようにする)
  const arrowLeft = Math.max(
    ARROW_SIZE,
    Math.min(Math.round((centerX - left - ARROW_SIZE / 2) * 2) / 2, width - ARROW_SIZE * 2),
  );
  // ページ座標で position: absolute に置く。fixed にしないのは、別の層に描かれて矢印の縁のにじみ方が変わるため
  return { top: top + window.scrollY, left: left + window.scrollX, side, arrowLeft };
}
