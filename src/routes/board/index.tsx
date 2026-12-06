import { BOARD_TITLE } from "@shared/site";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { useTitle } from "@/lib/use-document-title";

import { BoardView } from "./-components/BoardView";
import { loadBoardPage } from "./-lib/data/board-loader";

// 板: ログイン済みの人のメモ。未ログインなら loader がランディング (/) へ転送する (issue #156)
export const Route = createFileRoute("/board/")({
  // Board は loader の結果を初期値にして以後は自身の state で管理するため、
  // 戻ってきたときに古いキャッシュを一瞬でも表示しないよう、離れたら即キャッシュを捨てる
  gcTime: 0,
  // セッション確認も loader で行う (beforeLoad だと、それが済むまでこのルートのチャンクの取得が始まらない。issue #110)
  loader: async () => {
    const board = await loadBoardPage();
    if (!board) throw redirect({ to: "/", replace: true });
    return board;
  },
  component: BoardPage,
});

function BoardPage() {
  const data = Route.useLoaderData();
  // 他のページから戻ってきたときにも板のタイトルに戻す
  useTitle(BOARD_TITLE);
  return <BoardView data={data} />;
}
