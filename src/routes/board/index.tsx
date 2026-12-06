import { BOARD_TITLE } from "@shared/site";
import { useNavigate } from "@solidjs/router";
import { createEffect, createMemo, onSettled, Show } from "solid-js";

import { useTitle } from "@/lib/use-document-title";

import { BoardView } from "./-components/BoardView";
import { boardQuery, forgetBoard } from "./-lib/data/board-query";

// 板: ログイン済みの人のメモ。未ログインならランディング (/) へ移す (issue #156)。
// データはルートの preload がページのチャンクと並行して取り始めたもの (boardQuery) を読む (issue #110)
export default function BoardPage() {
  const board = createMemo(() => boardQuery());
  const navigate = useNavigate();
  createEffect(
    () => board(),
    (data) => {
      if (data === null) navigate("/", { replace: true });
    },
  );
  // Board は開いたときのデータを初期値にして以後は自身の状態で持つので、戻ってきたときに古いデータを
  // 一瞬でも見せないよう、離れたらキャッシュを捨てる
  onSettled(() => forgetBoard);
  // 他のページから戻ってきたときにも板のタイトルに戻す
  useTitle(BOARD_TITLE);
  return <Show when={board()}>{(data) => <BoardView data={data()} />}</Show>;
}
