import { type ReactNode, useEffect, useRef, useState } from "react";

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
export function ActionButton({
  tooltip,
  label,
  run,
  size = "xs",
  className,
  disabled,
  children,
}: {
  /** ホバーで出す短い名前 */
  tooltip: string;
  /** 読み上げ用 (何が対象かを含む) */
  label: string;
  /** 実行して結果メッセージを返す。throw したら「失敗しました」を出す */
  run: () => Promise<string>;
  size?: IconButtonSize;
  /** 置き場所ごとの追加のクラス (カードの上の行のタッチ用の当たり判定など) */
  className?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(timerRef.current ?? undefined), []);

  const show = (f: Feedback) => {
    setFeedback(f);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setFeedback(null);
    }, FEEDBACK_MS);
  };

  const onClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      show({ ok: true, message: await run() });
    } catch {
      // ブラウザのエラー文言 (英語) はそのまま出さない
      show({ ok: false, message: "失敗しました" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Tooltip label={feedback?.message ?? tooltip} opened={feedback ? true : undefined} withArrow>
        <IconButton
          variant="subtle"
          color="gray"
          size={size}
          // 普段はカードの上の行のラベル (dimmed) と同じ色に揃える。
          // 結果表示中はチェック / × を teal / red で見せる。
          // color は gray のまま、アイコンの色だけ変える (色付きにするとクリック直後のホバー背景が緑/赤に光る)
          className={[
            feedback ? (feedback.ok ? classes.succeeded : classes.failed) : classes.muted,
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label={label}
          loading={busy}
          disabled={disabled}
          onMouseDown={keepEditorFocus}
          onClick={() => void onClick()}
        >
          {feedback ? feedback.ok ? <CheckIcon size={14} /> : <XIcon size={14} /> : children}
        </IconButton>
      </Tooltip>
      {/* Tooltip (role="tooltip") は読み上げられないので、結果はここで通知する */}
      <VisuallyHidden role="status" aria-live="polite">
        {feedback?.message}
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
