import type { TagIcon } from "@shared/constants";
import type { JSX } from "@solidjs/web";
import { createEffect, onSettled, Repeat, Show } from "solid-js";

import { Svg } from "@/components/TablerIcon";
import { TagIconSvg } from "@/components/TagIcon";

import type { FigureTurn } from "../-lib/use-figure-sequence";
import { useInView } from "../-lib/use-in-view";

import classes from "./FeatureFigures.module.css";

// 本物の部品 (SectionRow 等) を使わないのは、板の状態 (保存・編集・タグの一覧の文脈) が無いと描けず、
// ランディングに板の処理を持ち込むことになるため。
// 図を読み上げさせないのは、図は飾りで、言いたいことは各節の見出しが言うため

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
    finishIfAllDone();
    element.addEventListener("animationend", finishIfAllDone);
    return () => element.removeEventListener("animationend", finishIfAllDone);
  });
  // Animation.play() で巻き戻さないのは、animation-play-state を上書きし、画面の外へ出たときに data-playing で
  // 止められなくなるため。巻き戻しても onDone を取り消さないのは、下の図の順番を待たせ直さないため。
  // 動かしてよくない間 (見えかけ・上の図を待っている) に押せなくするのは、巻き戻すと最初の絵で止まってしまうため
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
  soon?: boolean;
  tag?: TagIcon;
  actions?: JSX.Element;
  class?: string;
  children: JSX.Element;
};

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

function Line(props: { width: Width }) {
  return <span class={[classes.line, classes[props.width]]} />;
}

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

const WORDS = 4;

function Words(props: { class: string }) {
  return (
    <span class={props.class}>
      <Repeat count={WORDS}>{() => <span class={classes.word} />}</Repeat>
    </span>
  );
}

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
