import { createMemo, onSettled, Show } from "solid-js";

import { Alert } from "@/components/Alert";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { formatDateTime } from "../-lib/data/board";
import type { BoardData } from "../-lib/data/board-loader";
import { Board } from "./board/Board";

import classes from "./BoardView.module.css";

/**
 * userId をセッションから取らないのは、アカウント切り替えではセッションが板の取り直しより先に変わり、
 * Board を前のアカウントの内容のまま作り直して、新しい板が来ても作り直されなくなるため (issue #52)
 */
export function BoardView(props: { data: BoardData }) {
  // オンラインで開いた後にキャッシュが返ってきても閲覧専用にしないのは、作り直すとオフラインで入力した未保存分が
  // キャッシュの内容で上書きされるため
  const live = createMemo((prev?: boolean) => prev === true || !props.data.offline);
  const readOnly = () => props.data.offline && !live();
  const boardKey = () => `${props.data.userId}-${readOnly() ? "offline" : "online"}`;
  // すぐに動かさないのは、「戻る」ではルーターが同じ settle の後で前の高さへ戻すため。
  // ルーター全体の scrollRestoration を切らないのは、文書のページの「戻る」まで先頭に戻るため
  onSettled(() => {
    queueMicrotask(() => window.scrollTo({ top: 0 }));
  });
  return (
    // gap で間隔を取らないのは、常在の空のライブリージョンにも間隔が付くため
    <div class={classes.root}>
      {/* h1 を画面に出さないのは、板の見た目をメモだけにしておくため (#120) */}
      <VisuallyHidden as="h1" tabindex={-1}>
        板
      </VisuallyHidden>
      {/* 入れ物ごと出し入れしないのは、ライブリージョンは中身と同時に挿入されると読み上げられないことが多いため (#126)。
          Alert の既定の role="alert" にしないのは、入れ物と二重になるため */}
      <div role="status">
        <Show when={readOnly()}>
          <Alert tone="attention" role="note" class={classes.offlineNote}>
            {`オフラインのため閲覧のみです (${props.data.cachedAt !== null ? formatDateTime(props.data.cachedAt) : "前回取得"} 時点の内容)。`}
            オンラインに戻ると自動的に最新の内容を読み込みます。
          </Alert>
        </Show>
      </div>
      {/* 子を引数の無い関数で渡さないのは、key が変わっても作り直されないため */}
      <Show when={boardKey()} keyed>
        <Board
          sections={props.data.sections}
          revision={props.data.revision}
          tags={props.data.tags}
          userId={props.data.userId}
          readOnly={readOnly()}
        />
      </Show>
    </div>
  );
}
