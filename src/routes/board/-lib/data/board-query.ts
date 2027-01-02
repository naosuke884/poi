import { query } from "@solidjs/router";

import { loadBoardPage } from "./board-loader";

export const boardQuery = query(() => loadBoardPage(), "board");

// boardQuery.key ("board") で消さないのは、キャッシュは引数込みのキー (keyFor) で持っていて、それでは消えないため
export function forgetBoard() {
  query.delete(boardQuery.keyFor());
}
