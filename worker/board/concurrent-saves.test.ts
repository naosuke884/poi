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

// 試行ごとに D1 を立て直すと 1 回 0.3 秒かかるので、1 つの D1 の表を試行ごとに空にして使い回す

const USER_ID = "u1";
const TAB_COUNT = 3;
const TTL_MS = MEMO_TTL_DAYS * DAY_MS;
const START = Date.UTC(2026, 11, 1);

type Tab = {
  sections: EditableSection[];
  saved: DraftSection[];
  revision: string | null;
  deleted: Map<string, string | undefined>;
  lagMs: number;
};

type World = {
  db: D1Database;
  tabs: Tab[];
  lifetimes: Map<string, { createdAt: string; expiresAt: string }>;
  // 書く内容を使い回さないのは、偶然同じ内容だと、マージが「変えていない」と見なすため
  seq: number;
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

async function pull(world: World, tab: Tab) {
  const remote = await getBoard(world);
  if (remote.revision === tab.revision) return;
  tab.sections = mergeBoard(tab.sections, tab.saved, remote.sections, NO_TAGS);
  tab.saved = toSaved(remote.sections);
  tab.revision = remote.revision;
}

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
  for (const row of after) {
    expect(
      world.agentDeleted.has(row.content),
      `エージェントが消した「${row.content}」が保存で戻った`,
    ).toBe(false);
  }
  recordLifetimes(world, saved);

  const afterIds = new Set(after.map((row) => row.id));
  for (const row of before) {
    if (afterIds.has(row.id)) continue;
    expect(
      tab.deleted.has(row.id) && tab.deleted.get(row.id) === row.content,
      `このタブで消していないセクション「${row.content}」が保存で消えた`,
    ).toBe(true);
  }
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

const save = tabIndex.map((t): Command => ({
  check: () => true,
  run: async (_, world) => {
    const tab = world.tabs[t]!;
    if ((await saveOnce(world, tab)) !== "stale") return;
    await pull(world, tab);
    expect(await saveOnce(world, tab)).not.toBe("stale");
  },
  toString: () => `save(tab${t})`,
}));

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
