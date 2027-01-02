import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";

import { IconButton, type IconButtonSize } from "@/components/IconButton";
import { CheckIcon, Svg, XIcon } from "@/components/TablerIcon";
import { Tooltip } from "@/components/Tooltip";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { keepEditorFocus } from "../../-lib/keep-editor-focus";

import classes from "./ActionButton.module.css";

const FEEDBACK_MS = 1500;

type Feedback = { ok: boolean; message: string };

export function ActionButton(props: {
  tooltip: string;
  label: string;
  run: () => Promise<string>;
  size?: IconButtonSize;
  class?: string;
  disabled?: boolean;
  children: JSX.Element;
}) {
  const [busy, setBusy] = createSignal(false);
  const [feedback, setFeedback] = createSignal<Feedback | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 二度押しを busy() で止めないのは、書いた値は反映 (flush) されるまで読めず、続けて届いたクリックが
  // 走り出す前の値を読むことがあるため
  let running = false;
  onSettled(() => () => clearTimeout(timer));

  const show = (f: Feedback) => {
    setFeedback(f);
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      setFeedback(null);
    }, FEEDBACK_MS);
  };

  const onClick = async () => {
    if (running) return;
    running = true;
    setBusy(true);
    try {
      show({ ok: true, message: await props.run() });
    } catch {
      // ブラウザのエラー文言を出さないのは、英語のため
      show({ ok: false, message: "失敗しました" });
    } finally {
      running = false;
      setBusy(false);
    }
  };

  return (
    <>
      <Tooltip
        label={feedback()?.message ?? props.tooltip}
        opened={feedback() ? true : undefined}
        withArrow
      >
        {(trigger) => (
          <IconButton
            {...trigger}
            variant="subtle"
            color="gray"
            size={props.size ?? "xs"}
            // color を色付きにしないのは、クリック直後のホバー背景が緑 / 赤に光るため
            class={[
              feedback() ? (feedback()?.ok ? classes.succeeded : classes.failed) : classes.muted,
              props.class,
            ]}
            aria-label={props.label}
            loading={busy()}
            disabled={props.disabled}
            onMouseDown={keepEditorFocus}
            onClick={() => void onClick()}
          >
            <Show when={feedback()} fallback={props.children}>
              {(f) => (
                <Show when={f().ok} fallback={<XIcon size={14} />}>
                  <CheckIcon size={14} />
                </Show>
              )}
            </Show>
          </IconButton>
        )}
      </Tooltip>
      {/* 結果を Tooltip だけで知らせないのは、role="tooltip" は読み上げられないため */}
      <VisuallyHidden role="status" aria-live="polite">
        {feedback()?.message}
      </VisuallyHidden>
    </>
  );
}

export function CopyIcon() {
  return (
    <Svg size={14}>
      <path d="M7 7m0 2.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z" />
      <path d="M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1" />
    </Svg>
  );
}
