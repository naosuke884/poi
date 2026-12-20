import type { TagIcon } from "@shared/constants";
import type { JSX } from "@solidjs/web";
import { createEffect, onSettled, Repeat, Show } from "solid-js";

import { Svg } from "@/components/TablerIcon";
import { TagIconSvg } from "@/components/TagIcon";

import type { FigureTurn } from "../-lib/use-figure-sequence";
import { useInView } from "../-lib/use-in-view";

import classes from "./FeatureFigures.module.css";

// 特徴ごとの図。板の見た目 (机の上の白いカード、上の行の「あと N 日」、タグの札) を縮めて描き、
// 文字は線に置き換えて (何が書いてあるかではなく、何が起きるかだけを見せる)、
// 何が起きるかを短いアニメーションで見せる。本物の部品 (SectionRow 等) を使わないのは、
// 板の状態 (保存・編集・タグの一覧の文脈) が無いと描けず、ランディングに板の処理を持ち込むことになるため。
// 図は飾りで、言いたいことは各節の見出しが言うので、読み上げからは隠す (aria-hidden)

/**
 * 図の入れ物 (机の色の台は節が敷く)。順番が来て見えている間だけアニメーションを進め (data-playing。
 * それまでは最初の絵で止めておく)、見え方と動き終わったことを順番の係 (useFigureSequence) に知らせる。
 * 動かしている間は、押すと最初から動き直す
 */
function FigureFrame(props: { turn: FigureTurn; class: JSX.ClassValue; children: JSX.Element }) {
  let element!: HTMLDivElement;
  const view = useInView();
  createEffect(
    () => view.inView(),
    (inView) => props.turn.onInViewChange(inView),
  );
  onSettled(() => {
    if (typeof element.getAnimations !== "function") return;
    const finishIfAllDone = () => {
      if (element.getAnimations({ subtree: true }).every((a) => a.playState === "finished"))
        props.turn.onDone();
    };
    // 動きを減らす設定ではアニメーションが無いので、最初から動き終わっている
    finishIfAllDone();
    element.addEventListener("animationend", finishIfAllDone);
    return () => element.removeEventListener("animationend", finishIfAllDone);
  });
  // 巻き戻しは currentTime で行う。Animation.play() は animation-play-state を上書きし、
  // 画面の外へ出たときに data-playing で止められなくなるため使わない。
  // 動き終わった扱い (onDone) はそのまま残し、下の図の順番を待たせ直さない。
  // 動かしてよくない間 (見えかけ・上の図を待っている) に巻き戻すと、最初の絵で止まってしまうので押せなくする
  const replay = () => {
    if (!props.turn.mayPlay() || typeof element.getAnimations !== "function") return;
    for (const animation of element.getAnimations({ subtree: true })) animation.currentTime = 0;
  };
  return (
    <div
      ref={(el) => {
        element = el;
        view.ref(el);
      }}
      aria-hidden="true"
      class={classes.frame}
      data-playing={props.turn.mayPlay() || undefined}
      onClick={replay}
    >
      <div class={props.class}>{props.children}</div>
    </div>
  );
}

type MiniCardProps = {
  /** 残り 1 日 (日数の線を橙にする) */
  soon?: boolean;
  tag?: TagIcon;
  actions?: JSX.Element;
  class?: string;
  /** 本文 (Line などの線) */
  children: JSX.Element;
};

/** 板のセクションのカードを縮めたもの。上の行に残り日数とタグ / 操作、下に本文 (どれも線で描く) */
function MiniCard(props: MiniCardProps) {
  return (
    <div class={[classes.card, props.class]}>
      <div class={classes.topRow}>
        <span class={props.soon ? classes.lifeSoon : classes.life} />
        <span class={classes.spacer} />
        <Show when={props.tag}>
          {(tag) => (
            <span class={classes.tagIcon}>
              <TagIconSvg icon={tag()} size={14} />
            </span>
          )}
        </Show>
        {props.actions}
      </div>
      <div class={classes.body}>{props.children}</div>
    </div>
  );
}

type Width = "w70" | "w55" | "w40";

/** 本文の 1 行の線 */
function Line(props: { width: Width }) {
  return <span class={[classes.line, classes[props.width]]} />;
}

/** 板のカードの右上の × (削除ボタン)。押されるのは pressed のときだけ */
function DeleteMark(props: { pressed?: boolean }) {
  return (
    <span class={[classes.deleteButton, { [classes.pressed]: props.pressed }]}>
      <Svg size={14}>
        <path d="M18 6l-12 12" />
        <path d="M6 6l12 12" />
      </Svg>
    </span>
  );
}

/** 削除: 上のセクションの × を押すと、そのセクションがすぐ消えて、下のセクションが詰まる */
export function DeleteFigure(props: { turn: FigureTurn }) {
  return (
    <FigureFrame turn={props.turn} class={[classes.stack, classes.deleteScene]}>
      <MiniCard class={classes.deleted} actions={<DeleteMark pressed />}>
        <Line width="w55" />
      </MiniCard>
      <MiniCard class={classes.moveUpAfterDelete} actions={<DeleteMark />}>
        <Line width="w70" />
      </MiniCard>
      <MiniCard class={classes.moveUpAfterDelete} actions={<DeleteMark />}>
        <Line width="w40" />
      </MiniCard>
    </FigureFrame>
  );
}

/** 消える: いちばん古いセクションだけが溶けるように消える */
export function ExpiryFigure(props: { turn: FigureTurn }) {
  return (
    <FigureFrame turn={props.turn} class={[classes.stack, classes.expiryScene]}>
      <MiniCard>
        <Line width="w55" />
      </MiniCard>
      <MiniCard>
        <Line width="w70" />
      </MiniCard>
      <MiniCard soon class={classes.expiring}>
        <Line width="w40" />
      </MiniCard>
    </FigureFrame>
  );
}

/** 絞り込み: 仕事のタグの札を選ぶと、仕事のタグのセクションだけが残って詰まる */
export function TagFilterFigure(props: { turn: FigureTurn }) {
  return (
    <FigureFrame turn={props.turn} class={[classes.stack, classes.tagsScene]}>
      <div class={classes.filterBar}>
        <span class={[classes.pill, classes.pillAll]}>
          <span class={classes.pillLine} />
        </span>
        <span class={[classes.pill, classes.pillWork]}>
          <TagIconSvg icon="work" size={14} />
          <span class={classes.pillLine} />
        </span>
        <span class={classes.pill}>
          <TagIconSvg icon="shopping" size={14} />
          <span class={classes.pillLine} />
        </span>
      </div>
      <MiniCard tag="work">
        <Line width="w55" />
      </MiniCard>
      <MiniCard tag="shopping" class={classes.filteredOut}>
        <Line width="w40" />
      </MiniCard>
      <MiniCard tag="work" class={classes.moveUp}>
        <Line width="w70" />
      </MiniCard>
    </FigureFrame>
  );
}

// パソコンで打ってスマホに届く文の語の数。語を一つずつ出す遅れと語ごとの幅は CSS の nth-child で付けているので、
// 増やすなら CSS も足す
const WORDS = 4;

/** 文を語ごとの線で描く */
function Words(props: { class: string }) {
  return (
    <span class={props.class}>
      <Repeat count={WORDS}>{() => <span class={classes.word} />}</Repeat>
    </span>
  );
}

/** 端末の画面の中の板: ヘッダーと、机に並んだカード。1 枚目に children (打つ / 届く文) */
function MiniApp(props: { cardClass: string; children: JSX.Element }) {
  return (
    <div class={classes.app}>
      <div class={classes.appHeader}>
        <span class={classes.appLogo} />
        <span class={classes.spacer} />
        <span class={classes.appAvatar} />
      </div>
      <div class={classes.appDesk}>
        <MiniCard class={props.cardClass}>{props.children}</MiniCard>
        <MiniCard>
          <Line width="w55" />
        </MiniCard>
        <MiniCard soon>
          <Line width="w40" />
        </MiniCard>
      </div>
    </div>
  );
}

/** パソコンからスマホへの矢印。灰色の点線で描き、その上に同期するときだけ藍の線を引く */
function SyncArrow() {
  const route = "M4 18 C14 4 34 4 44 16";
  return (
    <svg
      class={classes.syncArrow}
      viewBox="0 0 48 24"
      fill="none"
      stroke="currentColor"
      stroke-width={2}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={route} stroke-dasharray="3 4" vector-effect="non-scaling-stroke" />
      <path d="M43.5 10L44 16L38.2 14.4" vector-effect="non-scaling-stroke" />
      <path class={classes.sync} d={route} pathLength={1} vector-effect="non-scaling-stroke" />
    </svg>
  );
}

/** どこでも: パソコンで書いたメモが、スマホにも同じように出る */
export function DevicesFigure(props: { turn: FigureTurn }) {
  return (
    <FigureFrame turn={props.turn} class={classes.devices}>
      <div class={classes.laptop}>
        <div class={classes.laptopLid}>
          <div class={classes.laptopScreen}>
            <MiniApp cardClass={classes.writingCard}>
              <Words class={classes.typed} />
            </MiniApp>
          </div>
        </div>
        <div class={classes.laptopBase} />
      </div>
      <SyncArrow />
      <div class={classes.phone}>
        <div class={classes.phoneScreen}>
          <MiniApp cardClass={classes.receivingCard}>
            <Words class={classes.received} />
          </MiniApp>
        </div>
      </div>
    </FigureFrame>
  );
}
