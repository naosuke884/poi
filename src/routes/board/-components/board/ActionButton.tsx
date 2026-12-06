import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";

import { IconButton, type IconButtonSize } from "@/components/IconButton";
import { CheckIcon, Svg, XIcon } from "@/components/TablerIcon";
import { Tooltip } from "@/components/Tooltip";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { keepEditorFocus } from "../../-lib/keep-editor-focus";

import classes from "./ActionButton.module.css";

// 結果の表示 (チェック / ×) を出しておく時間
const FEEDBACK_MS = 1500;

type Feedback = { ok: boolean; message: string };

/**
 * 押すと処理を 1 つ走らせる小さなアイコンのボタン (セクションのコピー / スクショ、絞り込みのバーのまとめてコピー)。
 * 押した結果は Tooltip とアイコン (チェック / ×) で短く知らせる (通知ライブラリは使わない)。
 * 読み上げ用には同じ文言を隠しテキストのライブリージョンに出す。
 * mousedown を止めて、編集中のエディタを blur させない
 */
export function ActionButton(props: {
  /** ホバーで出す短い名前 */
  tooltip: string;
  /** 読み上げ用 (何が対象かを含む) */
  label: string;
  /** 実行して結果メッセージを返す。throw したら「失敗しました」を出す */
  run: () => Promise<string>;
  size?: IconButtonSize;
  /** 置き場所ごとの追加のクラス (カードの上の行のタッチ用の当たり判定など) */
  class?: string;
  disabled?: boolean;
  children: JSX.Element;
}) {
  const [busy, setBusy] = createSignal(false);
  const [feedback, setFeedback] = createSignal<Feedback | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 走っている間の二度押しは busy() では止めない: 書いた値は反映 (flush) されるまで読めないので、
  // 続けて届いたクリックが走り出す前の値を読むことがある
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
      // ブラウザのエラー文言 (英語) はそのまま出さない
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
            // 普段はカードの上の行のラベル (dimmed) と同じ色に揃える。
            // 結果表示中はチェック / × を teal / red で見せる。
            // color は gray のまま、アイコンの色だけ変える (色付きにするとクリック直後のホバー背景が緑/赤に光る)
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
      {/* Tooltip (role="tooltip") は読み上げられないので、結果はここで通知する */}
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
