import { Show } from "solid-js";

import { Tooltip } from "@/components/Tooltip";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { dayLeft, type PinDay } from "../../../-lib/pin";

import classes from "./DayTimer.module.css";

const PIE = 2 * Math.PI * 3.25;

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
      {/* 数字を読ませないのは、数字だけでは何の数か伝わらないため */}
      <span class={classes.count} aria-hidden="true">
        {props.count}
      </span>
      <VisuallyHidden>
        {COUNT_LABEL[props.day]} {props.count} 件
      </VisuallyHidden>
    </span>
  );
}
