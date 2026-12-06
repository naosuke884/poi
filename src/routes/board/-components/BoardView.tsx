import { createMemo, onSettled, Show } from "solid-js";

import { Alert } from "@/components/Alert";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { formatDateTime } from "../-lib/data/board";
import type { BoardData } from "../-lib/data/board-loader";
import { Board } from "./board/Board";

import classes from "./BoardView.module.css";

/**
 * ログイン済みのときの板 (オフラインでキャッシュしか無ければ閲覧専用の注意書きを添える)。
 * userId はセッションからではなく板のデータから取る: アカウント切り替え (UserMenu の setActive → revalidate) では
 * セッションが先に切り替わり、板を取り直し終えるまで sections は前のアカウントのまま描かれる。
 * セッションの userId で Board を作り直すとその瞬間に前の内容のまま作り直してしまい、
 * 新しい板が来ても作り直されず表示が 1 回前のままになる (issue #52)。
 * 板のデータの userId なら sections と必ず同じアカウントで、板の到着と同時に変わる
 */
export function BoardView(props: { data: BoardData }) {
  // 一度でもオンラインで (最新の内容で) 開いたかどうか。
  // オンラインで開いた後にオフラインになり、復帰時の取り直し (OfflineBanner の revalidate) が
  // まだ失敗してキャッシュが返ってきても、編集中の板を閲覧専用に作り直さない
  // (作り直すとオフラインで入力した未保存分がキャッシュの内容で上書きされて失われる)。
  // 閲覧専用にするのは、最初からキャッシュでしか開けていないときだけ
  const live = createMemo((prev?: boolean) => prev === true || !props.data.offline);
  const readOnly = () => props.data.offline && !live();
  // キャッシュ表示 (閲覧のみ) → オンライン復帰で最新を取得したときは作り直して最新の内容にする。
  // 編集中 (readOnly でない) 間は offline が変わっても作り直さない (未保存分を保持するため)。
  // アカウント切り替えでは userId (板のデータ由来。上記) が変わるので、作り直して切り替え先の板にする (issue #52)
  const boardKey = () => `${props.data.userId}-${readOnly() ? "offline" : "online"}`;
  // 板を開いたら先頭から見せる (スクロールしたページから移ってくると、その高さのまま出ることがある)。
  // 取り直し (オンライン復帰など) ではこのコンポーネントは作り直されないので、そのときは動かさない。
  // ブラウザの「戻る」ではルーターが同じ settle の後で前の高さへ戻すので、その後に回す
  // (ルーター全体の scrollRestoration を切ると、文書のページの「戻る」まで先頭に戻ってしまう)
  onSettled(() => {
    queueMicrotask(() => window.scrollTo({ top: 0 }));
  });
  return (
    // 並びの間隔 (gap) は付けず、注意書きとの間隔は Alert の下の余白で取る (常在の空のライブリージョンに間隔が付かないように)
    <div class={classes.root}>
      {/* 見出しで画面の構造をたどれるよう、画面には出さない h1 を置く (板の見た目はメモだけにしておく。#120)。
          ページを移ったときのフォーカス先にもなる (tabindex={-1}。#121) */}
      <VisuallyHidden as="h1" tabindex={-1}>
        板
      </VisuallyHidden>
      {/* ライブリージョンは中身と同時に挿入されると読み上げられないことが多いので、入れ物は常に置いておき
          Alert だけを出し入れする (#126)。Alert の既定の role="alert" は入れ物と二重になるので note にする */}
      <div role="status">
        <Show when={readOnly()}>
          <Alert tone="attention" role="note" class={classes.offlineNote}>
            {`オフラインのため閲覧のみです (${props.data.cachedAt !== null ? formatDateTime(props.data.cachedAt) : "前回取得"} 時点の内容)。`}
            オンラインに戻ると自動的に最新の内容を読み込みます。
          </Alert>
        </Show>
      </div>
      {/* key が変わったら Board を作り直す。子は要素で渡す (引数の無い関数で渡すと、key が変わっても作り直されない) */}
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
