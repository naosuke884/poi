import { BOARD_TITLE } from "@shared/site";
import { useNavigate } from "@solidjs/router";
import { createEffect, createMemo, onSettled, Show } from "solid-js";

import { useTitle } from "@/lib/use-document-title";

import { BoardView } from "./-components/BoardView";
import { boardQuery, forgetBoard } from "./-lib/data/board-query";

export default function BoardPage() {
  const board = createMemo(() => boardQuery());
  const navigate = useNavigate();
  createEffect(
    () => board(),
    (data) => {
      if (data === null) navigate("/", { replace: true });
    },
  );
  // 離れても boardQuery のキャッシュを残さないのは、Board が開いたときのデータを初期値にして以後は自身の状態で持つので、
  // 戻ってきたときに古いデータを一瞬見せるため
  onSettled(() => forgetBoard);
  useTitle(BOARD_TITLE);
  return <Show when={board()}>{(data) => <BoardView data={data()} />}</Show>;
}
