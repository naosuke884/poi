import { Show } from "solid-js";

import { Tooltip } from "@/components/Tooltip";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { dayLeft, type PinDay } from "../../../-lib/pin";

import classes from "./DayTimer.module.css";

// 内側の円の周の長さ (r = 3.25)。線の太さを半径の 2 倍にして、線の長さで扇形を描く
const PIE = 2 * Math.PI * 3.25;

/** 20px の円 1 つ。ratio (0〜1) のぶんだけ内側を扇形に塗る */
function Pie(props: { ratio: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <circle cx={12} cy={12} r={9.5} stroke-width={2} />
      <circle
        cx={12}
        cy={12}
        r={3.25}
        stroke-width={6.5}
        stroke-dasharray={`${(PIE * props.ratio).toFixed(2)} ${PIE.toFixed(2)}`}
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}

const COUNT_LABEL: Record<PinDay, string> = { today: "今日やるメモ", tomorrow: "明日やるメモ" };

/**
 * 棚の左上のタイマー: 今日の残りで減る円 (24 時間で 1 周、0 時に空になる)。明日の棚は、その右に明日の 1 日ぶんの
 * 塗りつぶした円を並べ、2 つで 1 つのタイマーとして読ませる。その右に棚のメモの数を数字だけで出す。
 * 「今日」「明日」の文字や日付は出さず、残り時間はカーソルを合わせたときのツールチップと読み上げだけで伝える
 */
export function DayTimer(props: { now: number; day: PinDay; count: number }) {
  const left = () => dayLeft(props.now, props.day);
  return (
    <span class={classes.head} data-day={props.day}>
      <Tooltip label={left().label} withArrow>
        {(trigger) => (
          <span {...trigger} class={classes.timer} role="img" aria-label={left().label}>
            <Pie ratio={left().ratio} />
            <Show when={props.day === "tomorrow"}>
              <Pie ratio={1} />
            </Show>
          </span>
        )}
      </Tooltip>
      {/* 数字だけでは何の数か読み上げで伝わらないので、読み上げには「今日やるメモ 3 件」と読ませる */}
      <span class={classes.count} aria-hidden="true">
        {props.count}
      </span>
      <VisuallyHidden>
        {COUNT_LABEL[props.day]} {props.count} 件
      </VisuallyHidden>
    </span>
  );
}
