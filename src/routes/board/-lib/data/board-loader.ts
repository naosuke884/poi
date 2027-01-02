import { api } from "@/lib/api";
import { fetchOrOffline, OfflineError } from "@/lib/offline";
import { clearOfflineCaches } from "@/lib/offline-caches";

import type { BoardSection } from "./board";
import { readCachedBoard, writeCachedBoard } from "./board-cache";
import { getLoginState, type LoginContext } from "./login-state";
import type { Tag } from "./tags";

export type BoardData = {
  sections: BoardSection[];
  revision: string | null;
  tags: Tag[];
  offline: boolean;
  cachedAt: number | null;
  // 持ち主を今のセッションから別に読まないのは、sections と同じスナップショットから取って BoardView の key にするため (issue #52)
  userId: string;
};

export async function loadBoardPage(): Promise<BoardData | null> {
  const { session } = await getLoginState();
  return loadBoard(session);
}

export async function loadBoard(session: LoginContext["session"]): Promise<BoardData | null> {
  if (session === null) return null;
  const userId = session.user.id;
  // 返ってきた時刻にしないのは、サーバが読んだのは送った後のどこかで、その間に保存されたキャッシュを古い内容で上書きするため
  const requestedAt = Date.now();
  let res;
  try {
    res = await fetchOrOffline(() => api.board.$get());
  } catch (e) {
    if (!(e instanceof OfflineError)) throw e;
    const cached = readCachedBoard(userId);
    if (!cached) {
      throw new OfflineError(
        "オフラインのため、板を取得できません (まだ一度も取得していないためキャッシュもありません)。",
      );
    }
    return {
      sections: cached.sections,
      revision: null,
      tags: cached.tags,
      offline: true,
      cachedAt: cached.cachedAt,
      userId,
    };
  }
  if (res.status === 401) {
    clearOfflineCaches();
    return null;
  }
  if (!res.ok) throw new Error("板の取得に失敗しました");
  const { sections, revision, tags } = await res.json();
  // 登録済みのタグをここでキャッシュに書かないのは、板を開いたままデータを取り直したとき (オンライン復帰など)、
  // その一覧は開いた板 (useBoardTags) の持つ一覧より古いことがあるため
  writeCachedBoard(userId, { sections }, requestedAt);
  return { sections, revision, tags, offline: false, cachedAt: null, userId };
}
