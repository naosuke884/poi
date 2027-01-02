import { type BeforeLeaveEventArgs, revalidate, useBeforeLeave } from "@solidjs/router";
import { type Accessor, createEffect, createSignal, onSettled } from "solid-js";

import { api } from "@/lib/api";
import { fetchOrOffline, isOffline, OfflineError } from "@/lib/offline";
import { readCachedUser } from "@/lib/session-cache";

import {
  applySaved,
  type BoardSection,
  type DraftSection,
  type EditableSection,
  overLimitMessage,
  pruneExpired,
  sameDraft,
  toDraft,
  toPutPayload,
  toSaved,
} from "../data/board";
import { writeCachedBoard } from "../data/board-cache";
import type { Tag } from "../data/tags";
import { mergeBoard } from "./board-merge";
import type { SaveState, SaveStatus } from "./save-status";
import type { Latest } from "./use-board-sections";

const AUTOSAVE_DELAY_MS = 1000;

type RemoteBoard = { sections: BoardSection[]; revision: string | null; tags: Tag[] };

// キャッシュ済みユーザーを確かめずに書かないのは、ログアウト / セッション切れや切り替えの後に完了した
// 取得 / 保存が、消したキャッシュを作り直してしまうため
function cacheBoard(
  userId: string,
  board: { sections: BoardSection[]; tags?: Tag[] },
  asOf?: number,
) {
  if (readCachedUser()?.id === userId) writeCachedBoard(userId, board, asOf);
}

async function putBoard(
  userId: string,
  revision: string | null,
  draft: DraftSection[],
): Promise<{ sections: (BoardSection | null)[]; revision: string }> {
  const res = await api.board.$put({ json: toPutPayload(userId, revision, draft) });
  if (res.status === 409) {
    const body = (await res.json()) as { error?: string };
    if (body.error === "UserMismatch") throw new UserMismatchError();
    if (body.error === "Stale") throw new StaleError();
  }
  if (!res.ok) throw new Error(`保存に失敗しました (${res.status})`);
  const saved = await res.json();
  cacheBoard(userId, { sections: saved.sections.filter((s) => s !== null) });
  return saved;
}

async function getBoard(userId: string): Promise<RemoteBoard> {
  const requestedAt = Date.now();
  const res = await api.board.$get();
  if (!res.ok) throw new Error(`板の取得に失敗しました (${res.status})`);
  const board = await res.json();
  if (board.userId !== userId) throw new UserMismatchError();
  // 登録済みのタグをここでキャッシュに書かないのは、届いた一覧を使うかは useBoardTags が決め、使った一覧をそちらが書くため
  cacheBoard(userId, { sections: board.sections }, requestedAt);
  return board;
}

class UserMismatchError extends Error {
  constructor() {
    super("別のアカウントに切り替わったため、保存しませんでした");
    this.name = "UserMismatchError";
  }
}

class StaleError extends Error {
  constructor() {
    super("別の場所で板が更新されていました");
    this.name = "StaleError";
  }
}

// 引数を accessor にしないのは、userId / readOnly が変わるときは Board ごと作り直されるため
export function useBoardAutosave(options: {
  initial: BoardSection[];
  initialRevision: string | null;
  userId: string;
  readOnly: boolean;
  latestRef: Latest<EditableSection[]>;
  commit: (next: EditableSection[]) => void;
  onTags: (tags: Tag[], requestedAt: number) => void;
  registeredAsOf: (tags: Tag[], requestedAt: number) => ReadonlySet<string>;
}): { update: (next: EditableSection[]) => void; saveState: Accessor<SaveState | null> } {
  const { userId, readOnly, latestRef, commit, onTags, registeredAsOf } = options;
  let saved: DraftSection[] = toSaved(options.initial);
  let revision = options.initialRevision;

  // ハンドラが status() を読まないのは、signal は反映 (flush) されるまで前の値を返すため
  const [status, setStatusSignal] = createSignal<SaveStatus>("saved");
  let statusNow: SaveStatus = "saved";
  const setStatus = (next: SaveStatus) => {
    statusNow = next;
    setStatusSignal(next);
  };
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);

  // 保存と取り直しを同時に走らせないのは、どちらも saved と画面を書き換えるため
  let inFlight = false;
  // isOffline() だけで判断しないのは、navigator.onLine が true のままでも通信できないことがあるため
  let unreachable = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancelTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  // 期限を過ぎたセクションを送り返さないのは、新しい期限で作り直されるため (issue #74)
  const dropExpired = () => {
    const pruned = pruneExpired(latestRef.current, saved, Date.now());
    if (!pruned) return;
    saved = saved.filter((s) => !pruned.expiredIds.has(s.id ?? ""));
    commit(pruned.next);
  };

  const hasChanges = () => !sameDraft(toDraft(latestRef.current), saved);

  const pull = async () => {
    const requestedAt = performance.now();
    const remote = await fetchOrOffline(() => getBoard(userId));
    // タグを版が変わったときだけ反映しないのは、タグの登録・名前の変更・削除は板の版を進めないため
    onTags(remote.tags, requestedAt);
    if (remote.revision === revision) return;
    commit(
      mergeBoard(
        latestRef.current,
        saved,
        remote.sections,
        registeredAsOf(remote.tags, requestedAt),
      ),
    );
    saved = toSaved(remote.sections);
    revision = remote.revision;
  };

  const onUserMismatch = (e: UserMismatchError) => {
    setStatus("error");
    setErrorMessage(e.message);
    revalidate();
  };

  const save = async () => {
    cancelTimer();
    if (inFlight) return;

    dropExpired();
    const draft = toDraft(latestRef.current);
    if (sameDraft(draft, saved)) {
      setStatus("saved");
      return;
    }
    const limit = overLimitMessage(draft);
    if (limit !== null) {
      setStatus("error");
      setErrorMessage(limit);
      return;
    }
    if (isOffline()) {
      unreachable = true;
      setStatus("offline");
      return;
    }

    inFlight = true;
    setStatus("saving");
    setErrorMessage(null);

    let synced = false;
    try {
      try {
        const updated = await fetchOrOffline(() => putBoard(userId, revision, draft));
        commit(applySaved(latestRef.current, draft, updated.sections, saved));
        saved = toSaved(updated.sections.filter((u) => u !== null));
        revision = updated.revision;
      } catch (e) {
        if (!(e instanceof StaleError)) throw e;
        await pull();
      }
      synced = true;
      unreachable = false;
      setStatus(hasChanges() ? "dirty" : "saved");
    } catch (e) {
      if (e instanceof UserMismatchError) {
        onUserMismatch(e);
      } else if (e instanceof OfflineError) {
        unreachable = true;
        setStatus("offline");
      } else {
        setStatus("error");
        setErrorMessage(e instanceof Error ? e.message : "保存に失敗しました");
      }
    } finally {
      inFlight = false;
    }

    // 続けての保存を即座にしないのは、入力が続く限り PUT が連発するため
    if (synced && hasChanges()) scheduleSave();
  };

  const scheduleSave = () => {
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      void save();
    }, AUTOSAVE_DELAY_MS);
  };

  const update = (next: EditableSection[]) => {
    commit(next);
    if (sameDraft(toDraft(next), saved)) {
      cancelTimer();
      // 保存中に saved にしないのは、完了後に保存済みになるのは送った別の内容なため
      if (!inFlight) setStatus("saved");
      return;
    }
    if (!inFlight) setStatus("dirty");
    scheduleSave();
  };

  // 保存中に取り直さず、取り直せなくてもやり直さないのは、古い版のままの保存は断られて取り直すため
  const refresh = async () => {
    if (inFlight || isOffline()) return;
    inFlight = true;
    let pulled = false;
    try {
      await pull();
      pulled = true;
    } catch (e) {
      if (e instanceof UserMismatchError) onUserMismatch(e);
    } finally {
      inFlight = false;
    }
    if (!pulled) return;
    if (hasChanges()) {
      if (statusNow === "saved") setStatus("dirty");
      scheduleSave();
    } else {
      cancelTimer();
      setStatus("saved");
    }
  };

  onSettled(() => {
    if (readOnly) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onFocus = () => void refresh();
    const onOnline = () => {
      const s = statusNow;
      if (s === "offline" || s === "error" || s === "dirty") void save();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  });

  // 保存中に送らないのは、完了時の続けての保存 (save 内のタイマー) に任せるため。オフラインで送らないのは、
  // 届かない (離れる前に useBeforeLeave で確認済み) ため。signal を読まないのは、片付けの最中は書いたものが
  // 反映されるのを待てないため
  onSettled(() => () => {
    cancelTimer();
    const pruned = pruneExpired(latestRef.current, saved, Date.now());
    const base = pruned ? saved.filter((s) => !pruned.expiredIds.has(s.id ?? "")) : saved;
    const draft = toDraft(pruned?.next ?? latestRef.current);
    if (inFlight || isOffline() || sameDraft(draft, base)) return;
    if (overLimitMessage(draft) !== null) return;
    const before = saved;
    void putBoard(userId, revision, draft)
      .catch(async (e) => {
        if (!(e instanceof StaleError)) throw e;
        const requestedAt = performance.now();
        const remote = await getBoard(userId);
        const merged = toDraft(
          mergeBoard(
            latestRef.current,
            before,
            remote.sections,
            registeredAsOf(remote.tags, requestedAt),
          ),
        );
        if (overLimitMessage(merged) !== null) return;
        await putBoard(userId, remote.revision, merged);
      })
      .catch(() => {
        // エラーを出さないのは、離脱後で出す UI が無いため (ネットワーク断でその編集が失われるのはスコープ外)
      });
  });

  const retry = () => void save();
  const saveState = () =>
    readOnly ? null : { status: status(), errorMessage: errorMessage(), retry };

  createEffect(
    () => status() !== "saved",
    (unsaved) => {
      if (!unsaved) return;
      const handler = (e: BeforeUnloadEvent) => e.preventDefault();
      window.addEventListener("beforeunload", handler);
      return () => window.removeEventListener("beforeunload", handler);
    },
  );

  // オンラインのときに SPA 内の遷移を確かめないのは、アンマウント時にその場で保存するため。
  // 確かめるかを描画時の status で決めないのは、オフラインになっても描画は起きず、通信できなかった後の入力で
  // status は dirty に戻るので、自動保存の前の移動を止められないため (HAY-54)
  const confirmLeave = () => {
    if (!hasChanges() || !(isOffline() || unreachable)) return false;
    return !window.confirm(
      "オフラインのため未保存の変更を保存できません。このページを離れると変更は失われます。移動しますか?",
    );
  };
  // 同じパスへの遷移 (絞り込みの切り替えで URL のクエリだけを書き換える) を確かめないのは、板を離れないため
  const staysOnPage = (e: BeforeLeaveEventArgs) =>
    typeof e.to === "string" && new URL(e.to, location.origin).pathname === e.from.pathname;
  useBeforeLeave((e) => {
    if (!readOnly && !e.defaultPrevented && !staysOnPage(e) && confirmLeave()) e.preventDefault();
  });

  return { update, saveState };
}
