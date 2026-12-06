import { query } from "@solidjs/router";

import { loadBoardPage } from "./board-loader";

/**
 * 板 (/board) のページのデータ。ルートの preload (ページのチャンクの読み込みと並行) とページが同じものを読む (issue #110)
 */
export const boardQuery = query(() => loadBoardPage(), "board");

/**
 * 板を離れたらキャッシュを捨て、次に開いたときは取り直す (古い板を一瞬でも見せない)。
 * boardQuery.key ("board") では消えない: キャッシュは引数込みのキー (keyFor) で持っている
 */
export function forgetBoard() {
  query.delete(boardQuery.keyFor());
}
