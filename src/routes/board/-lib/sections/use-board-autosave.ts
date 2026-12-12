import { revalidate, useBeforeLeave } from "@solidjs/router";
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

// 入力停止からこの時間だけ待ってから保存する
const AUTOSAVE_DELAY_MS = 1000;

/** サーバにある板 (取得 / 保存の結果) とその版 */
type RemoteBoard = { sections: BoardSection[]; revision: string | null; tags: Tag[] };

// ログアウト / セッション切れ (キャッシュ済みユーザーが消える) や切り替えの後に完了した取得 / 保存では、
// 消したキャッシュを作り直さない
function cacheBoard(
  userId: string,
  board: { sections: BoardSection[]; tags?: Tag[] },
  asOf?: number,
) {
  if (readCachedUser()?.id === userId) writeCachedBoard(userId, board, asOf);
}

/**
 * 板を保存し (PUT /api/board)、成功したらオフライン閲覧用のキャッシュも更新して、保存後のセクションと版を返す。
 * セクションは送った順に並び、サーバが期限切れとして作らなかったものは null (issue #94)。
 * 通常の自動保存とアンマウント時の保存の両方がこれを通る (どちらの経路でもキャッシュが古いまま残らないように)。
 * 上限の確認は呼び出し側で済ませておく。
 * - ログイン中のアカウントが userId と違えば (別タブ / 別の操作で切り替わった) 保存されず、UserMismatchError
 * - revision より後に別の場所で保存されていれば保存されず、StaleError (取り込んでから保存し直す)
 */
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

/** 板を取り直す (GET /api/board)。ログイン中のアカウントが userId と違えば UserMismatchError */
async function getBoard(userId: string): Promise<RemoteBoard> {
  const requestedAt = Date.now();
  const res = await api.board.$get();
  if (!res.ok) throw new Error(`板の取得に失敗しました (${res.status})`);
  const board = await res.json();
  if (board.userId !== userId) throw new UserMismatchError();
  // 登録済みのタグは書かない: 届いた一覧を使うかは useBoardTags が決め、使った一覧をキャッシュにも書く
  cacheBoard(userId, { sections: board.sections }, requestedAt);
  return board;
}

/** 保存しようとした板の持ち主と、ログイン中のアカウントが違う */
class UserMismatchError extends Error {
  constructor() {
    super("別のアカウントに切り替わったため、保存しませんでした");
    this.name = "UserMismatchError";
  }
}

/** 保存の前提にした版より後に、別の端末 / タブで板が保存されていた */
class StaleError extends Error {
  constructor() {
    super("別の場所で板が更新されていました");
    this.name = "StaleError";
  }
}

/**
 * 板の自動保存と保存状態。編集操作はすべて update() を通す (状態を更新し、自動保存を予約する)。
 * - 入力停止から 1 秒後に丸ごと保存し、保存状態はヘッダーのアイコン (SaveStatusIcon) に出す
 * - アンマウント時は debounce 待ちの編集をその場で保存し、未保存の間はタブを閉じる /
 *   リロード / SPA 内の遷移 (オフライン時) の前に確認を出す
 * - オフラインの間は送らずに待ち、online イベントで再送する
 * - 別の端末 / タブで保存された板を上書きしない (issue #72): 保存には前提にした版を付け、断られたら
 *   取り直して手元の変更を重ね (mergeBoard)、保存し直す。タブに戻ってきたときも取り直して重ねる
 *   (開いたままの古い板が残り続けないように)
 * onTags は、取り直した板と一緒に届いた登録済みのタグを渡す先 (別の端末での登録・名前の変更・削除を反映する)。
 * registeredAsOf は、取り直した板に手元の変更を重ねるときに登録済みとして扱うタグの id (useBoardTags の registeredAsOf)。
 * requestedAt は取りに行った時刻 (performance.now())。その後に手元でタグを変えていれば、届いた一覧は古い
 * latestRef / commit は useBoardSections が持つ画面上のセクション (signal は描画用、処理は latestRef を読む)。
 * commit は状態の差し替えだけで、保存後にサーバの id / 期限を戻すのにも使う。
 * 引数はどれも開いている間は変わらない (userId / readOnly が変わるときは Board ごと作り直される)
 */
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
  // サーバに保存済みのもの (差分の有無の判定と、取り直した板に手元の変更を重ねるときの基準) とその版
  let saved: DraftSection[] = toSaved(options.initial);
  let revision = options.initialRevision;

  // 保存状態。ハンドラは書いたそばから読めるよう控え (statusNow) を読む
  const [status, setStatusSignal] = createSignal<SaveStatus>("saved");
  let statusNow: SaveStatus = "saved";
  const setStatus = (next: SaveStatus) => {
    statusNow = next;
    setStatusSignal(next);
  };
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);

  // 保存中 / 取り直し中 (どちらも saved と画面を書き換えるので、同時には走らせない)
  let inFlight = false;
  // 最後の保存が届かずに終わった (navigator.onLine が true のままでも、通信できなかったことがある)。
  // 保存できるまで残し、離れるときの保存も届かないものとして扱う
  let unreachable = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancelTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  // 期限を過ぎたセクションを画面から外す (pruneExpired。送り返すと新しい期限で作り直されるため: issue #74)。
  // サーバでももう見えない行なので、保存済みの控えからも除く
  const dropExpired = () => {
    const pruned = pruneExpired(latestRef.current, saved, Date.now());
    if (!pruned) return;
    saved = saved.filter((s) => !pruned.expiredIds.has(s.id ?? ""));
    commit(pruned.next);
  };

  /** 画面の内容が保存済みのものと違うか */
  const hasChanges = () => !sameDraft(toDraft(latestRef.current), saved);

  // 板を取り直し、版が変わっていれば画面に取り込む (手元の変更は残す。mergeBoard)。
  // 取り込んだ後に手元の変更が残っていれば、呼び出し側が続けて保存する
  const pull = async () => {
    const requestedAt = performance.now();
    const remote = await fetchOrOffline(() => getBoard(userId));
    // タグの登録・名前の変更・削除は板の版を進めないので、版が同じでも反映する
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

  // 別のアカウントに切り替わっていた: 保存しない。読み込み直して切り替え先の板にする
  // (板のデータの userId が変わるので、BoardView が Board ごと作り直す)
  const onUserMismatch = (e: UserMismatchError) => {
    setStatus("error");
    setErrorMessage(e.message);
    revalidate();
  };

  const save = async () => {
    cancelTimer();
    // 保存中なら何もしない (完了時に最新の内容と比べて、差分があれば続けて保存する)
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
    // 確実にオフラインなら送らずに待つ (online イベントで再試行する)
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
        // レスポンスは送った順に並ぶ (サーバが送られた順に対応付けて返す) ので、画面のセクションにサーバの id と期限を戻す。
        // 保存中の入力 (content) はそのまま残す (差分があれば続けて保存される)
        commit(applySaved(latestRef.current, draft, updated.sections, saved));
        saved = toSaved(updated.sections.filter((u) => u !== null));
        revision = updated.revision;
      } catch (e) {
        if (!(e instanceof StaleError)) throw e;
        // 別の場所で保存されていた (何も書かれていない)。取り直して手元の変更を重ね、下で保存し直す
        await pull();
      }
      synced = true;
      unreachable = false;
      // 保存中に入力があれば (取り直したときは手元の変更があれば)、まだ保存済みではない
      // (下で続けて保存する。その間もタブを閉じる前に確認を出す)
      setStatus(hasChanges() ? "dirty" : "saved");
    } catch (e) {
      if (e instanceof UserMismatchError) {
        onUserMismatch(e);
      } else if (e instanceof OfflineError) {
        // 入力内容はそのまま保持し、オンライン復帰時に再送する
        unreachable = true;
        setStatus("offline");
      } else {
        setStatus("error");
        setErrorMessage(e instanceof Error ? e.message : "保存に失敗しました");
      }
    } finally {
      inFlight = false;
    }

    // 保存中にさらに入力があれば (取り直したときは手元の変更が残っていれば)、debounce を挟んで続けて保存する
    // (失敗時は「再試行」に任せる)。即座に保存すると入力が続く限り PUT が連発するので、通常の自動保存と同じ待ち時間を置く
    if (synced && hasChanges()) scheduleSave();
  };

  const scheduleSave = () => {
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      void save();
    }, AUTOSAVE_DELAY_MS);
  };

  // 編集操作はすべてここを通す (状態を更新し、自動保存を予約する)
  const update = (next: EditableSection[]) => {
    commit(next);
    if (sameDraft(toDraft(next), saved)) {
      cancelTimer();
      // 保存中なら、完了後に保存済みになるのは送った別の内容なので「保存中…」のまま
      // (完了時に今の内容との差分を見て、続けて保存される)
      if (!inFlight) setStatus("saved");
      return;
    }
    // 保存中は「保存中…」のまま (完了後に続けて保存されるので、その時点で状態が更新される)
    if (!inFlight) setStatus("dirty");
    scheduleSave();
  };

  // タブに戻ってきたら (別のアプリ / タブ / ウィンドウから) 板を取り直し、別の場所で保存された内容を取り込む。
  // 保存中なら何もしない (その保存が古ければ断られて取り直す)。取り直せなければ次の保存に任せる
  // (古い版のままなら断られて取り直す)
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
    // 取り直している間の入力や、取り込んでも残った手元の変更を保存する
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
    // オンラインに復帰したら、オフラインで保存できなかった分 (や失敗したまま残っている分) を再送する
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

  // アンマウント時: タイマーを片付け、debounce 待ちの編集があればその場で保存する。
  // 保存中なら完了時のフォローアップ保存 (save 内のタイマー) に任せる。
  // オフラインなら送っても届かない (離れる前に useBeforeLeave で確認済み) ので何もしない。
  // 読むのは signal ではなく控え (latestRef など) だけ: 片付けの最中は、書いたものが反映されるのを待てない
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
        // 別の場所で保存されていた: 取り直して手元の変更を重ね、1 回だけ保存し直す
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
        // 離脱後なので UI には出せない。ネットワーク断ならその編集は失われる (スコープ外)
      });
  });

  // ヘッダーのアイコン (SaveStatusIcon) に出す保存状態 (編集中のときだけ。閲覧のみなら null)
  const retry = () => void save();
  const saveState = () =>
    readOnly ? null : { status: status(), errorMessage: errorMessage(), retry };

  // 未保存の内容がある間はタブを閉じる / リロード前に確認を出す
  createEffect(
    () => status() !== "saved",
    (unsaved) => {
      if (!unsaved) return;
      const handler = (e: BeforeUnloadEvent) => e.preventDefault();
      window.addEventListener("beforeunload", handler);
      return () => window.removeEventListener("beforeunload", handler);
    },
  );

  // オフラインで保存できていない変更がある間は、SPA 内の遷移も確認してから (アンマウント時の
  // 保存が届かず、入力内容が失われるため)。オンラインなら unmount 時にその場で保存するので確認しない。
  // 確認するかは描画時の status ではなく移る時点で決める: オフラインになっても描画は起きず、
  // 通信できなかった後の入力で status は dirty に戻るので、描画時に決めると自動保存の前の移動を止められない (HAY-54)。
  // タブを閉じる / リロードは上の beforeunload で扱う (ルーターはそこまでは見ない)
  const confirmLeave = () => {
    if (!hasChanges() || !(isOffline() || unreachable)) return false;
    return !window.confirm(
      "オフラインのため未保存の変更を保存できません。このページを離れると変更は失われます。移動しますか?",
    );
  };
  // クエリだけを変える移動 (絞り込みの切り替え) は、板に留まって unmount もしないので確かめない
  const staysOnPage = (to: string | number, from: string) =>
    typeof to === "string" && new URL(to, "http://localhost").pathname === from;
  useBeforeLeave((e) => {
    if (readOnly || e.defaultPrevented || staysOnPage(e.to, e.from.pathname)) return;
    if (confirmLeave()) e.preventDefault();
  });

  return { update, saveState };
}
