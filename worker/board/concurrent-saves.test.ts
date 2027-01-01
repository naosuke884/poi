import { DAY_MS, MEMO_TTL_DAYS } from "@shared/constants";
import fc from "fast-check";
import { Hono } from "hono";
import { expect, vi } from "vite-plus/test";

// worker から src は import しない決まり (worker-structure スキル) だが、このテストだけは画面側の保存の手順
// (取り直した板に手元の変更を重ねる mergeBoard など) を本物のルートに当てるのが目的なので、src の純粋な関数を使う。
// 型チェックは tsconfig.worker-src-test.json で別にする (worker のプロジェクトに src を混ぜない)
import {
  applySaved,
  type BoardSection,
  type DraftSection,
  type EditableSection,
  newSection,
  pruneExpired,
  sameDraft,
  toDraft,
  toEditable,
  toPutPayload,
  toSaved,
} from "../../src/routes/board/-lib/data/board";
import { mergeBoard } from "../../src/routes/board/-lib/sections/board-merge";
import { test } from "../d1-test";
import { createDb } from "../db";
import type { AppEnv } from "../types";
import { deleteMemo, readMemos } from "./memos";
import { boardRoutes } from "./routes";
import { sweepExpiredMemos } from "./sweep";

// 同じ板を開いた複数のタブを、use-board-autosave.ts の save / pull と同じ関数 (pruneExpired, applySaved, mergeBoard …) で
// 動かし、操作の列は fast-check で無作為に作る。
// 試行ごとに D1 を立て直すと 1 回 0.3 秒かかるので、1 つの D1 の表を試行ごとに空にして使い回す

const USER_ID = "u1";
const TAB_COUNT = 3;
const TTL_MS = MEMO_TTL_DAYS * DAY_MS;
const START = Date.UTC(2026, 11, 1);

/** 開いている 1 つのタブ (use-board-autosave.ts が持つものと同じ) */
type Tab = {
  sections: EditableSection[];
  /** サーバに保存済みのもの (差分の判定と、取り直した板に手元の変更を重ねるときの基準) */
  saved: DraftSection[];
  revision: string | null;
  /**
   * このタブで消したセクションの id と、消したときの保存済みの内容。保存でこの id の行が消えてよいのは、
   * サーバの内容がこのときのままのときだけ (別の場所で変えられていれば、取り直したときに戻すのが mergeBoard の約束)
   */
  deleted: Map<string, string | undefined>;
  /** 端末の時計の遅れ。遅れていると、期限を過ぎたセクションを画面から外さないまま送ってくる */
  lagMs: number;
};

type World = {
  db: D1Database;
  tabs: Tab[];
  /** サーバから返ってきた行の作成日時と期限 (id ごと)。一度決まったら変わらない */
  lifetimes: Map<string, { createdAt: string; expiresAt: string }>;
  /** 書き込む内容を重ならないようにする通し番号 (内容が偶然同じだと、マージが「変えていない」と見なすため) */
  seq: number;
  /** エージェント (MCP の delete_memo) が消したメモの本文 */
  agentDeleted: Set<string>;
};

type Command = fc.AsyncCommand<object, World>;

const app = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.set("user", { id: USER_ID } as NonNullable<AppEnv["Variables"]["user"]>);
    c.set("session", {} as NonNullable<AppEnv["Variables"]["session"]>);
    await next();
  })
  .route("/", boardRoutes);

// 登録済みのタグは扱わない (タグはどのセクションにも付けない)
const NO_TAGS: ReadonlySet<string> = new Set();

function recordLifetimes(world: World, sections: BoardSection[]) {
  for (const { id, createdAt, expiresAt } of sections) {
    const known = world.lifetimes.get(id);
    if (known) {
      expect({ createdAt, expiresAt }, `セクション ${id} の作成日時と期限が変わった`).toEqual(
        known,
      );
    } else {
      world.lifetimes.set(id, { createdAt, expiresAt });
    }
  }
}

function knownExpired(world: World, id: string): boolean {
  const lifetime = world.lifetimes.get(id);
  return lifetime !== undefined && Date.parse(lifetime.expiresAt) <= Date.now();
}

async function getBoard(world: World) {
  const res = await app.request("/", {}, { DB: world.db });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { sections: BoardSection[]; revision: string | null };
  recordLifetimes(world, body.sections);
  return body;
}

async function visibleRows(world: World) {
  const { results } = await world.db
    .prepare(
      "select id, content from memo where user_id = ? and expires_at > ? order by position, created_at",
    )
    .bind(USER_ID, Date.now())
    .all<{ id: string; content: string }>();
  return results;
}

/** 板を取り直し、版が変わっていれば手元の変更を重ねる (use-board-autosave.ts の pull) */
async function pull(world: World, tab: Tab) {
  const remote = await getBoard(world);
  if (remote.revision === tab.revision) return;
  tab.sections = mergeBoard(tab.sections, tab.saved, remote.sections, NO_TAGS);
  tab.saved = toSaved(remote.sections);
  tab.revision = remote.revision;
}

/**
 * 期限切れを外してから保存する (use-board-autosave.ts の save の 1 回分)。断られたら "stale"。
 * 保存できたら、その前後の行と返事から性質を確かめる
 */
async function saveOnce(world: World, tab: Tab): Promise<"same" | "stale" | "ok"> {
  const pruned = pruneExpired(tab.sections, tab.saved, Date.now() - tab.lagMs);
  if (pruned) {
    tab.saved = tab.saved.filter((s) => !pruned.expiredIds.has(s.id ?? ""));
    tab.sections = pruned.next;
  }
  const draft = toDraft(tab.sections);
  if (sameDraft(draft, tab.saved)) return "same";

  const before = await visibleRows(world);
  const res = await app.request(
    "/",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(toPutPayload(USER_ID, tab.revision, draft)),
    },
    { DB: world.db },
  );
  const body = (await res.json()) as {
    sections: (BoardSection | null)[];
    revision: string;
    error?: string;
  };
  if (res.status === 409) {
    expect(body.error).toBe("Stale");
    return "stale";
  }
  expect(res.status).toBe(200);
  const after = await visibleRows(world);
  const saved = body.sections.filter((s) => s !== null);
  // エージェントが消したメモは、開いたままのタブの保存で戻らない (そのタブで書き換えたものは、別の本文で残る)
  for (const row of after) {
    expect(
      world.agentDeleted.has(row.content),
      `エージェントが消した「${row.content}」が保存で戻った`,
    ).toBe(false);
  }
  recordLifetimes(world, saved);

  // 保存で消えた行は、このタブで消したもので、別の場所で変えられていないものだけ
  const afterIds = new Set(after.map((row) => row.id));
  for (const row of before) {
    if (afterIds.has(row.id)) continue;
    expect(
      tab.deleted.has(row.id) && tab.deleted.get(row.id) === row.content,
      `このタブで消していないセクション「${row.content}」が保存で消えた`,
    ).toBe(true);
  }
  // 保存で書き換わった内容は、このタブで書いたものだけ (別の場所での編集を古い内容に戻さない)
  const beforeContent = new Map(before.map((row) => [row.id, row.content]));
  const author = `tab${world.tabs.indexOf(tab)}-`;
  for (const row of after) {
    const previous = beforeContent.get(row.id);
    if (previous === undefined || previous === row.content) continue;
    expect(
      row.content.startsWith(author),
      `別の場所で書かれた「${previous}」が、このタブで書いていない「${row.content}」に戻った`,
    ).toBe(true);
  }
  // 送った id は、同じ行に保存されるか、期限切れとして捨てられるかのどちらか
  draft.forEach((sent, i) => {
    if (sent.id === null) return;
    const result = body.sections[i];
    if (result === null || result === undefined) {
      expect(
        knownExpired(world, sent.id),
        `期限前のセクション「${sent.content}」が捨てられた`,
      ).toBe(true);
    } else {
      expect(
        result.id,
        knownExpired(world, sent.id)
          ? `期限切れのセクション「${sent.content}」が別の行として作り直された`
          : `期限前のセクション「${sent.content}」が別の行に移った (期限が延びる)`,
      ).toBe(sent.id);
    }
  });
  // 保存後の板は、送って捨てられなかったセクションそのもの (順も)
  expect(after).toEqual(saved.map((s) => ({ id: s.id, content: s.content })));
  expect(saved.map((s) => s.content)).toEqual(
    draft.filter((_, i) => body.sections[i] !== null).map((s) => s.content),
  );

  tab.sections = applySaved(tab.sections, draft, body.sections, tab.saved);
  tab.saved = toSaved(saved);
  tab.revision = body.revision;
  return "ok";
}

const tabIndex = fc.nat({ max: TAB_COUNT - 1 });

/** タブを開き直す (板を読み込み直し、画面を取得した板にする) */
const reload = tabIndex.map((t): Command => ({
  check: () => true,
  run: async (_, world) => {
    const remote = await getBoard(world);
    const tab = world.tabs[t]!;
    tab.sections = toEditable(remote.sections);
    tab.saved = toSaved(remote.sections);
    tab.revision = remote.revision;
    tab.deleted.clear();
  },
  toString: () => `reload(tab${t})`,
}));

/** タブに戻ってきて取り直す (use-board-autosave.ts の refresh) */
const refresh = tabIndex.map((t): Command => ({
  check: () => true,
  run: async (_, world) => pull(world, world.tabs[t]!),
  toString: () => `refresh(tab${t})`,
}));

const add = fc.tuple(tabIndex, fc.nat()).map(([t, at]): Command => ({
  check: () => true,
  run: async (_, world) => {
    const tab = world.tabs[t]!;
    const content = `tab${t}-add${++world.seq}`;
    const next = [...tab.sections];
    next.splice(at % (next.length + 1), 0, newSection(content));
    tab.sections = next;
  },
  toString: () => `add(tab${t}, at ${at})`,
}));

const edit = fc.tuple(tabIndex, fc.nat()).map(([t, index]): Command => ({
  check: () => true,
  run: async (_, world) => {
    const tab = world.tabs[t]!;
    if (tab.sections.length === 0) return;
    const i = index % tab.sections.length;
    const content = `tab${t}-edit${++world.seq}`;
    tab.sections = tab.sections.map((s, j) => (j === i ? { ...s, content } : s));
  },
  toString: () => `edit(tab${t}, #${index})`,
}));

const remove = fc.tuple(tabIndex, fc.nat()).map(([t, index]): Command => ({
  check: () => true,
  run: async (_, world) => {
    const tab = world.tabs[t]!;
    if (tab.sections.length === 0) return;
    const i = index % tab.sections.length;
    const { id } = tab.sections[i]!;
    if (id !== null) tab.deleted.set(id, tab.saved.find((s) => s.id === id)?.content);
    tab.sections = tab.sections.filter((_, j) => j !== i);
  },
  toString: () => `delete(tab${t}, #${index})`,
}));

/** 自動保存。断られたら取り直して重ね、保存し直す (use-board-autosave.ts の save と、続けて予約される保存) */
const save = tabIndex.map((t): Command => ({
  check: () => true,
  run: async (_, world) => {
    const tab = world.tabs[t]!;
    if ((await saveOnce(world, tab)) !== "stale") return;
    await pull(world, tab);
    // ここまでの間に別のタブは動かないので、保存し直しは断られない
    expect(await saveOnce(world, tab)).not.toBe("stale");
  },
  toString: () => `save(tab${t})`,
}));

/**
 * 時計を進める。期限の境目 (作成から 30 日) の前後に当たるよう、30 日ちょうどとその前後も選ぶ。
 * Cron は毎時動くので、進めた後に後始末も動かす (cron)。動かないまま進むこともある (Cron の遅れや失敗)
 */
const tick = fc
  .tuple(fc.constantFrom(1, DAY_MS, DAY_MS, DAY_MS, TTL_MS - 1, TTL_MS, TTL_MS + 1), fc.boolean())
  .map(([ms, cron]): Command => ({
    check: () => true,
    run: async (_, world) => {
      vi.setSystemTime(Date.now() + ms);
      if (cron) await sweepExpiredMemos(createDb(world.db));
    },
    toString: () =>
      `tick(${ms % DAY_MS === 0 ? `${ms / DAY_MS} 日` : `${ms} ms`}${cron ? " + sweep" : ""})`,
  }));

/** エージェントが板を読み、メモを 1 つ消す (MCP の read_memos → delete_memo。HAY-309) */
const agentDelete = fc.nat().map((index): Command => ({
  check: () => true,
  run: async (_, world) => {
    const db = createDb(world.db);
    const memos = await readMemos(db, USER_ID, new Date());
    if (memos.length === 0) return;
    const target = memos[index % memos.length]!;
    expect(await deleteMemo(db, USER_ID, target.id, target.contentHash, new Date())).toBe(
      "deleted",
    );
    // 空のセクション (板が空になったときに画面が足すもの) は本文で見分けられないので数えない
    if (target.content !== "") world.agentDeleted.add(target.content);
  },
  toString: () => `agentDelete(#${index})`,
}));

const sweep = fc.constant<Command>({
  check: () => true,
  run: async (_, world) => {
    await sweepExpiredMemos(createDb(world.db));
  },
  toString: () => "sweep()",
});

test(
  "どのタブのどの順の保存・取り直し・時計・後始末・エージェントの削除でも、セクションが消えたり期限切れや削除から戻ったりしない (HAY-235, HAY-309)",
  { timeout: 120_000 },
  // d1-test.ts の型は、このファイルの tsconfig からは解決できない (宣言ファイルが vitest を直接参照する) ので書いておく
  async ({ db }: { db: D1Database }) => {
    await db
      .prepare("insert into user (id, name, email) values (?, ?, ?)")
      .bind(USER_ID, USER_ID, `${USER_ID}@example.com`)
      .run();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.constantFrom(0, DAY_MS, TTL_MS), {
            minLength: TAB_COUNT,
            maxLength: TAB_COUNT,
          }),
          fc.commands(
            [
              reload,
              refresh,
              add,
              add,
              edit,
              edit,
              remove,
              save,
              save,
              tick,
              tick,
              sweep,
              agentDelete,
            ],
            { maxCommands: 50, size: "max" },
          ),
          async (lags, commands) => {
            await db.batch([db.prepare("delete from memo"), db.prepare("delete from board")]);
            vi.setSystemTime(START);
            const world: World = {
              db,
              tabs: lags.map((lagMs) => ({
                sections: [],
                saved: [],
                revision: null,
                deleted: new Map(),
                lagMs,
              })),
              lifetimes: new Map(),
              seq: 0,
              agentDeleted: new Set(),
            };
            await fc.asyncModelRun(() => ({ model: {}, real: world }), commands);
          },
        ),
        { numRuns: 100 },
      );
    } finally {
      vi.useRealTimers();
    }
  },
);
