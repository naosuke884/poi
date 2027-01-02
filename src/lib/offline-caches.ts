import { memoExpiresAt } from "@shared/constants";

import {
  keysWithPrefix,
  readJson,
  removeByPrefix,
  removeItem,
  writeJson,
} from "@/lib/local-storage";
import { clearCachedUser } from "@/lib/session-cache";

// 板の中身を読み書きする board/-lib/data/board-cache.ts に置かないのは、ログアウト / アカウント削除 (ヘッダー) からも
// 消すため

const BOARD_CACHE_BASE_PREFIX = "poi:board-cache:";
const BOARD_CACHE_PREFIX = `${BOARD_CACHE_BASE_PREFIX}v2:`;

export const boardCacheKey = (userId: string) => `${BOARD_CACHE_PREFIX}${userId}`;

export function clearOfflineCaches(userIds?: string[]): void {
  clearCachedUser();
  if (userIds === undefined) removeByPrefix(BOARD_CACHE_BASE_PREFIX);
  else for (const id of userIds) removeItem(boardCacheKey(id));
}

type ExpiringBoardCache = { sections: { expiresAt: string; createdAt?: string | null }[] };

/**
 * キャッシュした期限だけを見ないのは、保存期間を 31 日以上に設定できた頃に書いたキャッシュが長い期限を持つため
 * (サーバでは drizzle/0012 で頭打ちにしてある)
 */
function cappedExpiry(s: { expiresAt: string; createdAt?: string | null }): string {
  if (s.createdAt == null) return s.expiresAt;
  const cap = memoExpiresAt(new Date(s.createdAt));
  if (Number.isNaN(cap.getTime())) return s.expiresAt;
  return new Date(s.expiresAt).getTime() > cap.getTime() ? cap.toISOString() : s.expiresAt;
}

// 表示から外すだけにしないのは、本文が端末に残り、「N 日で消える」と食い違うため (issue #115)
export function pruneBoardCache<T extends ExpiringBoardCache>(key: string, now: number): T | null {
  const cached = readJson<T>(key);
  if (!cached || !Array.isArray(cached.sections)) {
    if (cached !== null) removeItem(key);
    return null;
  }
  let changed = false;
  const sections = cached.sections.flatMap((s) => {
    // 壊れた欄で投げないのは、起動時 (main.tsx) に読むので、画面が出なくなるため
    if (typeof s !== "object" || s === null) {
      changed = true;
      return [];
    }
    const expiresAt = cappedExpiry(s);
    // 期限の読めないもの (NaN) を残さないのは、いつまでも端末に本文が残るため
    if (!(new Date(expiresAt).getTime() > now)) {
      changed = true;
      return [];
    }
    if (expiresAt === s.expiresAt) return [s];
    changed = true;
    return [{ ...s, expiresAt }];
  });
  if (!changed) return cached;
  const pruned = { ...cached, sections };
  writeJson(key, pruned);
  return pruned;
}

// 読むときの書き戻しだけにしないのは、キャッシュは取得に失敗したときしか読まないので、オンラインで使い続ける
// ユーザーや、この端末で使わなくなった別アカウントの板に期限切れの本文が残るため (issue #115)
export function pruneBoardCaches(now = Date.now()): void {
  for (const key of keysWithPrefix(BOARD_CACHE_BASE_PREFIX)) {
    if (key.startsWith(BOARD_CACHE_PREFIX)) pruneBoardCache(key, now);
    else removeItem(key);
  }
}
