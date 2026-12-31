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

/**
 * セクションのカードの上の行に並べる「コピー」ボタン (結果の知らせ方は ActionButton)
 */
export function SectionActions(props: {
  /** 読み上げ用の対象の名前 (「セクション 3」) */
  subject: string;
  /** テキストをクリップボードへ */
  onCopy: () => Promise<void>;
}) {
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

/**
 * カードの上の行の右端の削除ボタン (セクション)。押した後の「元に戻す」は Board の通知に任せる。
 * mousedown を止めて、編集中のエディタを blur させない
 */
export function SectionDeleteButton(props: {
  /** 読み上げ用の対象の名前 (SectionActions と同じ) */
  subject: string;
  /** viaKeyboard はキーボード (や支援技術) で押した (click の detail が 0。マウスやタップなら 1 以上) */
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
 * 上の行のピンのボタン (タグのボタンの左)。押すとメモを今日の棚に移し、もう一度押すと元の位置に戻す。
 * 明日の棚にあるメモも、押すと外れて元の位置に戻る。
 * 留めているときは塗り (今日の棚はリンクの色、明日の棚は控えめな色)、留めていないときは線だけの控えめな色。
 * 名前は押したら何が起きるかにする (留めているときは「ピンを外す」)。aria-pressed を併せないのは、名前が変わる
 * トグルに押下の状態まで付けると「ピンを外す、押されている」と二重に読まれるため。
 * 要素は同じ <button> のまま描き変える (作り直すと、押したそばからフォーカスが body に落ちる)
 */
export function SectionPinButton(props: {
  /** 読み上げ用の対象の名前 (SectionActions と同じ) */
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
 * 棚にあるメモの、ピンの左のボタン。今日の棚では「明日に送る」(押すと明日の棚へ)、明日の棚では「今日に戻す」
 * (押すと今日の棚へ)。色は留めていないピンと同じ控えめな色。
 * 両方を同じ <button> で描き分ける: 棚が 1 つしか無いとカードは押しても動かず、同じ位置のボタンが逆向きに
 * 変わるので、このボタンへのダブルクリックの 2 回目 (click の detail が 2 以上) を無視して、押したそばから戻るのを防ぐ。
 * 別の要素にすると、2 回目が新しい要素への 1 回目として届きうる。detail だけで決めないのは、カードが動いて
 * 別のメモの同じボタンが下に来たときの素早い 2 回目も detail が 2 になり、それは押したいものだから
 */
export function SectionMoveDayButton(props: {
  /** 読み上げ用の対象の名前 (SectionActions と同じ) */
  subject: string;
  /** メモが今どちらの棚にあるか */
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
            {/* 線だけのピンを縮めて左上に寄せ、右下に矢印を添える (明日へは右向き、今日へは左向き) */}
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
 * 上の行のタグのボタン。押すとタグを選ぶ欄 (SectionTags) が開き、もう一度押すと閉じる。
 * タグが付いていればそのタグのアイコン (名前はツールチップ)、付いていなければ控えめな色のタグのアイコンにする:
 * 付いているタグを見せる場所と変える入口を 1 つにまとめる (別々に置くと、もう 1 行要る)。
 * 名前を並べないのは、上の行を狭くしないため (長い名前はスマホでボタンを押し出す)。
 * mousedown を止めるのは他のボタンと同じ (先にエディタが blur すると、レイアウトが動いてクリックが外れる)。
 * 欄が開くとフォーカスはそちらへ移る
 */
export function SectionTagButton(props: {
  /** 読み上げ用の対象の名前 (SectionActions と同じ) */
  subject: string;
  /** 付いているタグ (無ければ null) */
  tag: string | null;
  /** 付いているタグのアイコン (分からなければ undefined。other の形になる) */
  icon: TagIcon | undefined;
  /** タグを選ぶ欄が開いているか */
  expanded: boolean;
  onClick: () => void;
  ref?: (el: HTMLButtonElement) => void;
}) {
  // タグの有無で見た目は変えるが、要素は同じ <button> のまま描き変える: 別の要素にすると、タグを付けた /
  // 外した拍子にボタンが作り直され、そこにあったフォーカスが body に落ちる
  return (
    // 付いているタグの名前はアイコンだけでは分からないので、ツールチップで見せる
    <Tooltip label={props.tag ?? "タグ"} withArrow>
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          class={[classes.touchTarget, classes.tagIconButton]}
          data-tagged={props.tag === null ? undefined : ""}
          aria-label={
            // タグの名前を頭に置く (ツールチップに見えている名前を音声入力で言えば押せるように)
            props.tag === null
              ? `${props.subject} のタグを選ぶ`
              : `${props.tag} (${props.subject} のタグを選ぶ)`
          }
          // 真偽値で渡すと false で属性ごと消え、閉じていることが伝わらない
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
 * 付いているタグの、押せない版 (オフラインの閲覧のみのとき)。アイコンに名前を添える
 * (ツールチップが無く、オフラインではアイコンが分からないこともあるため)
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
