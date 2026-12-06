import type { JSX } from "@solidjs/web";
import { createMemo, Match, Show, Switch } from "solid-js";

import { IconButton } from "@/components/IconButton";
import { Svg } from "@/components/TablerIcon";
import { Tooltip } from "@/components/Tooltip";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import {
  NO_SAVE_ANNOUNCEMENT,
  nextSaveAnnouncement,
  type SaveAnnouncement,
  type SaveState,
  type SaveStatus,
} from "../../../-lib/sections/save-status";

import classes from "./SaveStatusIcon.module.css";

const OFFLINE_SAVE_MESSAGE = "オフラインです。オンライン復帰後に再保存してください";

/**
 * ヘッダーに出す板の保存状態 (雲のアイコンのみ、説明は Tooltip)。
 * 雲+チェック = 保存済み、雲 = 未保存、雲+↑ = 保存中、雲に斜線 = オフライン、雲+! = 失敗。
 * 閲覧のみ (state が null) のときはアイコンを出さない。offline / error はクリックで再試行。
 * 今の状態の文言は隠しテキストで添える (読み上げの対象にはなるが、変わるたびには読まない)。
 *
 * 変化の読み上げは意味のあるものだけにする (#113、nextSaveAnnouncement)。入力のたびに
 * 「未保存の変更があります」→「保存中…」→「保存済み」と読むと割り込みが続くため。
 * オフライン / エラーは role="alert" で割り込んで伝え、そこから戻って保存できたら role="status" で「保存済み」と読む。
 * どちらのライブリージョンも中身が空のときも残しておく (中身と同時に挿入すると読み上げられないことが多い)
 */
export function SaveStatusIcon(props: { state: SaveState | null }) {
  // 前の状態の読み上げ文言から次を決める
  const announcement = createMemo((prev?: SaveAnnouncement) =>
    props.state
      ? nextSaveAnnouncement(
          prev ?? NO_SAVE_ANNOUNCEMENT,
          props.state.status,
          problemLabel(props.state),
        )
      : NO_SAVE_ANNOUNCEMENT,
  );
  return (
    <span class={classes.root}>
      <Show when={props.state}>{(state) => <Inner state={state()} />}</Show>
      <VisuallyHidden role="alert">{announcement().alert}</VisuallyHidden>
      <VisuallyHidden role="status">{announcement().status}</VisuallyHidden>
    </span>
  );
}

/** offline / error の文言 (ツールチップ・隠しテキスト・読み上げで共通)。それ以外は null */
function problemLabel(state: SaveState): string | null {
  switch (state.status) {
    case "offline":
      return OFFLINE_SAVE_MESSAGE;
    case "error":
      return `保存に失敗${state.errorMessage ? `: ${state.errorMessage}` : ""}`;
    default:
      return null;
  }
}

const STATUS_LABEL: Record<"saved" | "dirty" | "saving", string> = {
  saved: "保存済み",
  dirty: "未保存の変更があります",
  saving: "保存中…",
};

// 状態ごとに分けず、押せない状態 (Status) と押せる状態 (RetryStatus) の 2 つで描き分ける:
// 状態ごとに作り直すと、保存のたびにツールチップの対象が作り直され、マウスを載せて出ていたツールチップが消える
function Inner(props: { state: SaveState }) {
  return (
    <Switch>
      <Match when={problemLabel(props.state)}>
        {(label) => (
          <RetryStatus
            label={label()}
            color={props.state.status === "offline" ? "orange" : "red"}
            onRetry={() => props.state.retry()}
          >
            <StatusIcon status={props.state.status} />
          </RetryStatus>
        )}
      </Match>
      <Match when={props.state.status !== "offline" && props.state.status !== "error"}>
        <Status
          label={STATUS_LABEL[props.state.status as keyof typeof STATUS_LABEL]}
          color={props.state.status === "saving" ? "primary" : "gray"}
        >
          <StatusIcon status={props.state.status} />
        </Status>
      </Match>
    </Switch>
  );
}

function StatusIcon(props: { status: SaveStatus }) {
  return (
    <Switch>
      <Match when={props.status === "saved"}>
        <CloudCheckIcon />
      </Match>
      <Match when={props.status === "dirty"}>
        <CloudIcon />
      </Match>
      <Match when={props.status === "saving"}>
        <CloudUploadIcon />
      </Match>
      <Match when={props.status === "offline"}>
        <CloudOffIcon />
      </Match>
      <Match when={props.status === "error"}>
        <CloudExclamationIcon />
      </Match>
    </Switch>
  );
}

// クリックできない状態 (saved / dirty / saving)
function Status(props: { label: string; color: "gray" | "primary"; children: JSX.Element }) {
  return (
    <>
      <Tooltip label={props.label}>
        {(trigger) => (
          <span {...trigger} class={[classes.icon, classes[props.color]]} aria-hidden="true">
            {props.children}
          </span>
        )}
      </Tooltip>
      <VisuallyHidden>{props.label}</VisuallyHidden>
    </>
  );
}

// クリックで再試行する状態 (offline / error)。ボタンの役割はそのまま (role を上書きしない)
function RetryStatus(props: {
  label: string;
  color: "orange" | "red";
  onRetry: () => void;
  children: JSX.Element;
}) {
  return (
    <>
      <VisuallyHidden>{props.label}</VisuallyHidden>
      <Tooltip label={`${props.label} (クリックで再試行)`}>
        {(trigger) => (
          <IconButton
            {...trigger}
            variant="subtle"
            color={props.color}
            size="sm"
            aria-label="保存を再試行"
            onClick={() => props.onRetry()}
          >
            {props.children}
          </IconButton>
        )}
      </Tooltip>
    </>
  );
}

function CloudIcon() {
  return (
    <Svg size={18}>
      <path d="M6.657 18c-2.572 0 -4.657 -2.007 -4.657 -4.483c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 1.927 -1.551 3.487 -3.465 3.487h-11.878" />
    </Svg>
  );
}

function CloudCheckIcon() {
  return (
    <Svg size={18}>
      <path d="M11 18.004h-4.343c-2.572 -.004 -4.657 -2.011 -4.657 -4.487c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.38 0 2.573 .813 3.13 1.99" />
      <path d="M15 19l2 2l4 -4" />
    </Svg>
  );
}

function CloudUploadIcon() {
  return (
    <Svg size={18}>
      <path d="M7 18a4.6 4.4 0 0 1 0 -9a5 4.5 0 0 1 11 2h1a3.5 3.5 0 0 1 0 7h-1" />
      <path d="M9 15l3 -3l3 3" />
      <path d="M12 12l0 9" />
    </Svg>
  );
}

function CloudOffIcon() {
  return (
    <Svg size={18}>
      <path d="M9.58 5.548c.24 -.11 .492 -.207 .752 -.286c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 .957 -.383 1.824 -1.003 2.454m-2.997 1.033h-11.343c-2.572 -.004 -4.657 -2.011 -4.657 -4.487c0 -2.475 2.085 -4.482 4.657 -4.482c.13 -.582 .37 -1.128 .7 -1.62" />
      <path d="M3 3l18 18" />
    </Svg>
  );
}

function CloudExclamationIcon() {
  return (
    <Svg size={18}>
      <path d="M15 18.004h-8.343c-2.572 -.004 -4.657 -2.011 -4.657 -4.487c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 .957 -.383 1.824 -1.003 2.454" />
      <path d="M19 16v3" />
      <path d="M19 22v.01" />
    </Svg>
  );
}
