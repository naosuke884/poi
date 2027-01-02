import type { TagIcon } from "@shared/constants";
import { Show } from "solid-js";

import { CloseButton } from "@/components/IconButton";
import { Svg } from "@/components/TablerIcon";
import { TagIconSvg } from "@/components/TagIcon";
import { Tooltip } from "@/components/Tooltip";

import { keepEditorFocus } from "../../../-lib/keep-editor-focus";
import type { PinDay } from "../../../-lib/pin";
import { ActionButton, CopyIcon } from "../ActionButton";

import classes from "./SectionActions.module.css";

export function SectionActions(props: { subject: string; onCopy: () => Promise<void> }) {
  const copy = async () => {
    await props.onCopy();
    return "コピーしました";
  };
  return (
    <ActionButton
      class={classes.touchTarget}
      tooltip="コピー"
      label={`${props.subject} をコピー`}
      run={copy}
    >
      <CopyIcon />
    </ActionButton>
  );
}

export function SectionDeleteButton(props: {
  subject: string;
  onDelete: (viaKeyboard: boolean) => void;
}) {
  return (
    <Tooltip label="削除" withArrow>
      {(trigger) => (
        <CloseButton
          {...trigger}
          size="xs"
          class={[classes.touchTarget, classes.delete]}
          aria-label={`${props.subject} を削除`}
          onMouseDown={keepEditorFocus}
          onClick={(e) => props.onDelete(e.detail === 0)}
        />
      )}
    </Tooltip>
  );
}

/**
 * aria-pressed を併せないのは、名前が変わるトグルに押下の状態まで付けると「ピンを外す、押されている」と
 * 二重に読まれるため。
 * 留めているかで別の要素にしないのは、作り直すと押したそばからフォーカスが body に落ちるため
 */
export function SectionPinButton(props: {
  subject: string;
  pin: PinDay | null;
  onClick: () => void;
  ref?: (el: HTMLButtonElement) => void;
}) {
  const label = () => (props.pin === null ? "今日やる" : "ピンを外す");
  return (
    <Tooltip label={label()} withArrow>
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          class={[classes.touchTarget, classes.tagIconButton, classes.pinButton]}
          data-pinned={props.pin ?? undefined}
          aria-label={`${label()} (${props.subject})`}
          onMouseDown={keepEditorFocus}
          onClick={() => props.onClick()}
          ref={[trigger.ref, (el: HTMLButtonElement) => props.ref?.(el)]}
        >
          <Svg size={16}>
            <PinPaths fill={props.pin !== null} />
          </Svg>
        </button>
      )}
    </Tooltip>
  );
}

/**
 * 「明日に送る」と「今日に戻す」を別の要素にしないのは、棚が 1 つしか無いと同じ位置のボタンが逆向きに変わり、
 * ダブルクリックの 2 回目が新しい要素への 1 回目として届いて、押したそばから戻りうるため。
 * 2 回目を detail だけで決めないのは、カードが動いて別のメモの同じボタンが下に来たときの素早い 2 回目も
 * detail が 2 になり、それは押したいものだから
 */
export function SectionMoveDayButton(props: {
  subject: string;
  pin: PinDay;
  onClick: () => void;
  ref?: (el: HTMLButtonElement) => void;
}) {
  const label = () => (props.pin === "today" ? "明日に送る" : "今日に戻す");
  let lastClickAt = Number.NEGATIVE_INFINITY;
  const isRepeat = (e: MouseEvent) => {
    const repeat = e.detail >= 2 && e.timeStamp - lastClickAt < 1000;
    lastClickAt = e.timeStamp;
    return repeat;
  };
  return (
    <Tooltip label={label()} withArrow>
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          class={[classes.touchTarget, classes.tagIconButton]}
          aria-label={`${label()} (${props.subject})`}
          onMouseDown={keepEditorFocus}
          onClick={(e) => {
            if (!isRepeat(e)) props.onClick();
          }}
          ref={[trigger.ref, (el: HTMLButtonElement) => props.ref?.(el)]}
        >
          <Svg size={16}>
            <g transform="translate(-1 -2) scale(.82)">
              <PinPaths fill={false} />
            </g>
            <Show
              when={props.pin === "today"}
              fallback={
                <>
                  <path d="M22 20h-9" />
                  <path d="M16 17l-3 3l3 3" />
                </>
              }
            >
              <path d="M13 20h9" />
              <path d="M19 17l3 3l-3 3" />
            </Show>
          </Svg>
        </button>
      )}
    </Tooltip>
  );
}

function PinPaths(props: { fill: boolean }) {
  return (
    <>
      <path
        d="M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5 -1.5l1.5 -4l4 -4z"
        fill={props.fill ? "currentColor" : "none"}
      />
      <path d="M9 15l-4.5 4.5" />
      <path d="M14.5 4l5.5 5.5" />
    </>
  );
}

/**
 * 付いているタグを見せる場所と変える入口を別々に置かないのは、もう 1 行要るため。
 * 名前を並べないのは、長い名前はスマホでボタンを押し出すため
 */
export function SectionTagButton(props: {
  subject: string;
  tag: string | null;
  icon: TagIcon | undefined;
  expanded: boolean;
  onClick: () => void;
  ref?: (el: HTMLButtonElement) => void;
}) {
  // タグの有無で別の要素にしないのは、タグを付けた / 外した拍子にボタンが作り直され、そこにあったフォーカスが
  // body に落ちるため
  return (
    <Tooltip label={props.tag ?? "タグ"} withArrow>
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          class={[classes.touchTarget, classes.tagIconButton]}
          data-tagged={props.tag === null ? undefined : ""}
          aria-label={
            // 「のタグを選ぶ」を頭に置かないのは、ツールチップに見えている名前を音声入力で言っても押せないため
            props.tag === null
              ? `${props.subject} のタグを選ぶ`
              : `${props.tag} (${props.subject} のタグを選ぶ)`
          }
          // 真偽値で渡さないのは、false で属性ごと消え、閉じていることが伝わらないため
          aria-expanded={props.expanded ? "true" : "false"}
          onMouseDown={keepEditorFocus}
          onClick={() => props.onClick()}
          ref={[trigger.ref, (el: HTMLButtonElement) => props.ref?.(el)]}
        >
          <Show when={props.tag !== null} fallback={<UntaggedIcon />}>
            <TagIconSvg icon={props.icon} size={14} />
          </Show>
        </button>
      )}
    </Tooltip>
  );
}

/**
 * アイコンだけにしないのは、ツールチップが無く、オフラインではアイコンが分からないこともあるため
 */
export function SectionTagLabel(props: { tag: string; icon: TagIcon | undefined }) {
  return (
    <span class={classes.tagLabel}>
      <TagIconSvg icon={props.icon} size={14} />
      <span class={classes.tagName}>{props.tag}</span>
    </span>
  );
}

function UntaggedIcon() {
  return (
    <Svg size={14}>
      <path d="M7.5 7.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
      <path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592 -5.592a2.41 2.41 0 0 0 0 -3.408l-7.71 -7.71a2 2 0 0 0 -1.414 -.586h-5.172a3 3 0 0 0 -3 3z" />
    </Svg>
  );
}
