import {
  BOARD_MAX_LENGTH,
  BOARD_MAX_SECTIONS,
  boardLength,
  DAY_MS,
  MEMO_TTL_DAYS,
  memoExpiresAt,
  normalizeTag,
  TAG_MAX_REGISTERED,
  type TagIcon,
} from "@shared/constants";
import { and, asc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import { z } from "zod";

import { requireAuth } from "../auth/middleware";
import { createDb, type Db } from "../db";
import type { AppEnv } from "../types";
import { validate } from "../validate";
import { dropUnregisteredTags, planBoardSync } from "./board-sync";
import { mockJev } from "./jev-mock";
import { board, memo, tag } from "./schema";
import { chooseTagIcon, withBrandIcons } from "./tag-icon";

const tagNameSchema = z
  .string()
  .refine((name) => normalizeTag(name) === name, "タグの形が正しくありません");

const sectionSchema = z.object({
  id: z.string().min(1).nullable(),
  // 付けていない (古いクライアント) ときは、知らない id を従来どおり新しいセクションとして作る
  createdAt: z.iso.datetime().optional(),
  content: z.string().refine((s) => !s.includes("\r"), "セクションに CR は含められません"),
  // 項目ごと無い (タグの導入前から開いたままのページ) ときは、今のタグを変えない (board-sync.ts の IncomingSection)
  tagId: z.string().min(1).nullable().optional(),
  // ピンが外れる時刻 (留めていなければ null)。項目ごと無いときの扱いは tagId と同じ
  pinnedUntil: z.iso.datetime().nullable().optional(),
});

// 版 (revision) を送らないのは版の導入前のページ (開いたままの PWA) だけだが、確かめずに保存させると別の場所の保存を
// 消してしまうので 400 で断る (そのページは保存エラーを出し、リロードすれば新しいページで保存し直せる。HAY-43)
const putBoardSchema = z
  .object({
    userId: z.string().min(1),
    revision: z.string().min(1).nullable(),
    sections: z.array(sectionSchema).max(BOARD_MAX_SECTIONS),
  })
  .refine((v) => boardLength(v.sections) <= BOARD_MAX_LENGTH, {
    message: `板全体で ${BOARD_MAX_LENGTH} 文字までです`,
  });

// userId だけで絞らないのは、期限切れの行も、Cron が中身を消した後しばらく DB に残る (sweep.ts) ため
function visibleSections(userId: string, now: Date) {
  return and(eq(memo.userId, userId), gt(memo.expiresAt, now));
}

function selectBoard(db: Db, userId: string, now: Date) {
  return db
    .select()
    .from(memo)
    .where(visibleSections(userId, now))
    .orderBy(asc(memo.position), asc(memo.createdAt));
}

// selectBoard と別に読むと、間の保存で板と版が食い違うので、同じ batch に入れて同じ時点の版を読む
function selectRevision(db: Db, userId: string) {
  return db.select({ revision: board.revision }).from(board).where(eq(board.userId, userId));
}
/**
 * createdAt の判定だけでは、期限切れの id のうち見分けられない行 (保持日数を短く設定できた頃の、早く期限が来た行) がある (HAY-60)。
 * 期限切れの行を全部読むと、保持日数ぶん溜まった行を保存のたびに読むので、送られた id に絞る
 */
function selectExpiredIds(db: Db, userId: string, now: Date, sections: { id: string | null }[]) {
  const ids = sections.flatMap((section) => (section.id === null ? [] : [section.id]));
  return db
    .select({ id: memo.id })
    .from(memo)
    .where(
      and(
        eq(memo.userId, userId),
        lte(memo.expiresAt, now),
        inArray(memo.id, sql`(select value from json_each(${JSON.stringify(ids)}))`),
      ),
    );
}
function selectTags(db: Db, userId: string) {
  return db
    .select({ id: tag.id, name: tag.name, icon: tag.icon })
    .from(tag)
    .where(eq(tag.userId, userId))
    .orderBy(asc(tag.createdAt), asc(tag.name));
}

function tagNamed(userId: string, name: string) {
  return sql`exists (select 1 from ${tag} where ${tag.userId} = ${userId} and ${tag.name} = ${name})`;
}

function chooseTagIconFor(env: Env, db: Db, name: string) {
  return env.JEV_MOCK
    ? chooseTagIcon(db, name, "mock", mockJev)
    : chooseTagIcon(db, name, env.TYPESAFE_API_KEY);
}

type BoardRows = Awaited<ReturnType<typeof selectBoard>>;
type RevisionRows = Awaited<ReturnType<typeof selectRevision>>;

// drizzle の batch の結果は渡した順の tuple だが、書き込みの数が保存ごとに違うので末尾の 2 つの型は推論されない
// (キャストはここだけにする)
async function writeThenSelectBoard(
  db: Db,
  userId: string,
  now: Date,
  writes: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
): Promise<{ rows: BoardRows; revision: RevisionRows }> {
  const results = await db.batch([
    ...writes,
    selectBoard(db, userId, now),
    selectRevision(db, userId),
  ]);
  const [rows, revision] = results.slice(-2) as [BoardRows, RevisionRows];
  return { rows, revision };
}

const jsonRows = sql.identifier("j");
const jsonRow = sql`${jsonRows}.value`;

/**
 * 送られた tagId をそのまま書かないのは、前もって読んだ登録 (dropUnregisteredTags) との間に登録が消されると、
 * 消えたタグの id を書いてしまうため。
 * 前もって読んだ登録で外すのもやめないのは、突き合わせ (planBoardSync) が消えたタグの id を「タグの変更」と見て、
 * 何も変わらない行を書き直す (updatedAt を進める) ため
 */
const registeredTagId = (userId: string) =>
  sql<
    string | null
  >`(select ${tag.id} from ${tag} where ${tag.userId} = ${userId} and ${tag.id} = ${jsonRow}->>'tagId')`;

export const boardRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  // タグは板と一緒に返して、取得を 1 回で済ませる。
  // userId は、開いたままのタブが取り直したときに、別タブでアカウントが切り替わっていないか確かめるために返す
  .get("/", async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;
    const [sections, revision, tags] = await db.batch([
      selectBoard(db, userId, new Date()),
      selectRevision(db, userId),
      selectTags(db, userId),
    ]);
    return c.json({
      userId,
      sections,
      revision: revision[0]?.revision ?? null,
      tags: withBrandIcons(tags),
    });
  })
  .put("/", validate("json", putBoardSchema), async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;
    const now = new Date();
    const { userId: expectedUserId, revision: baseRevision, sections } = c.req.valid("json");
    // 切り替え前のアカウントの下書きが、切り替え後の cookie で送られてきた (別タブの自動保存など)。
    // 保存すると切り替え先の板が丸ごと置き換わるので断る (クライアントは保存をやめて読み込み直す)
    if (expectedUserId !== userId) {
      return c.json({ error: "UserMismatch" }, 409);
    }

    const [existing, current, expired, registered] = await db.batch([
      selectBoard(db, userId, now),
      selectRevision(db, userId),
      selectExpiredIds(db, userId, now, sections),
      db.select({ id: tag.id }).from(tag).where(eq(tag.userId, userId)),
    ]);
    // クライアントの知らない保存が間にあった。板を丸ごと置き換えるので、そのまま保存させると
    // その内容を消したり戻したりする (issue #72)
    if ((current[0]?.revision ?? null) !== baseRevision) {
      return c.json({ error: "Stale" }, 409);
    }
    const expiredCreatedAt = new Date(now.getTime() - MEMO_TTL_DAYS * DAY_MS);
    const plan = planBoardSync(
      existing,
      dropUnregisteredTags(sections, new Set(registered.map((row) => row.id))),
      expiredCreatedAt,
      new Set(expired.map((row) => row.id)),
    );

    // 上で版を確かめるだけでは、この batch までの間に割り込んだ別の保存を上書きしてしまう。
    // 書き込みは「この保存が版を進めた」ときだけ行い、割り込まれていれば何も書かない
    const revision = crypto.randomUUID();
    const committed = sql`exists (select 1 from ${board} where ${board.userId} = ${userId} and ${board.revision} = ${revision})`;

    // セクションは最大 BOARD_MAX_SECTIONS (1,000) 個あるので、行ごとに文を分けたり id を 1 つずつ
    // バインドしたりすると D1 の上限 (1 文あたりのバインド数 100、1 回の呼び出しあたりのクエリ数
    // 50 (Free) / 1,000 (Paid)) に当たる。行は JSON 配列 1 つにまとめてバインドし、json_each で
    // 展開して、更新 / 作成 / 削除をそれぞれ 1 文で済ませる (文の数もバインド数もセクション数によらない)
    const ops: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
      baseRevision === null
        ? db.insert(board).values({ userId, revision }).onConflictDoNothing()
        : db
            .update(board)
            .set({ revision })
            .where(and(eq(board.userId, userId), eq(board.revision, baseRevision))),
    ];
    if (plan.updates.length > 0) {
      ops.push(
        db
          .update(memo)
          .set({
            content: sql`${jsonRow}->>'content'`,
            position: sql`${jsonRow}->>'position'`,
            tagId: registeredTagId(userId),
            pinnedUntil: sql`${jsonRow}->>'pinnedUntil'`,
          })
          .from(sql`json_each(${JSON.stringify(plan.updates)}) as ${jsonRows}`)
          .where(and(eq(memo.id, sql`${jsonRow}->>'id'`), eq(memo.userId, userId), committed)),
      );
    }
    if (plan.inserts.length > 0) {
      // insert ... select は、select する列をテーブル定義と同じ順に並べる (drizzle の制約)
      ops.push(
        db.insert(memo).select((qb) =>
          qb
            .select({
              id: sql<string>`${jsonRow}->>'id'`.as("id"),
              userId: sql<string>`${userId}`.as("user_id"),
              content: sql<string>`${jsonRow}->>'content'`.as("content"),
              position: sql<number>`${jsonRow}->>'position'`.as("position"),
              createdAt: sql<number>`${now.getTime()}`.as("created_at"),
              updatedAt: sql<number>`${now.getTime()}`.as("updated_at"),
              expiresAt: sql<number>`${memoExpiresAt(now).getTime()}`.as("expires_at"),
              tagId: registeredTagId(userId).as("tag_id"),
              pinnedUntil: sql<number | null>`${jsonRow}->>'pinnedUntil'`.as("pinned_until"),
            })
            .from(sql`json_each(${JSON.stringify(plan.inserts)}) as ${jsonRows}`)
            .where(committed),
        ),
      );
    }
    if (plan.deletes.length > 0) {
      ops.push(
        db
          .delete(memo)
          .where(
            and(
              eq(memo.userId, userId),
              inArray(memo.id, sql`(select value from json_each(${JSON.stringify(plan.deletes)}))`),
              committed,
            ),
          ),
      );
    }
    // 保存後の行の取り直しも同じ batch (D1 では 1 トランザクション) に入れ、間に別の PUT が割り込んだ内容を返さない
    const { rows, revision: after } = await writeThenSelectBoard(db, userId, now, ops);
    if (after[0]?.revision !== revision) {
      return c.json({ error: "Stale" }, 409);
    }

    const byId = new Map(rows.map((row) => [row.id, row]));
    const saved: (BoardRows[number] | null)[] = [];
    for (const id of plan.ids) {
      const row = id === null ? null : byId.get(id);
      if (row === undefined) {
        // 突き合わせた既存の行が、読んでから書くまでの間に見えなくなった (期限切れ。別の保存なら
        // 上の版の確認で断っている)。保存自体は済んで版も進んだので、取り直してもらう
        return c.json({ error: "Stale" }, 409);
      }
      saved.push(row);
    }
    return c.json({ sections: saved, revision });
  });

const tagBodySchema = z.object({ name: tagNameSchema });
const tagIdSchema = z.object({ id: z.string().min(1) });
const tagRenameSchema = tagIdSchema.extend(tagBodySchema.shape);

export const tagRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .get("/", async (c) => {
    return c.json({ tags: withBrandIcons(await selectTags(createDb(c.env.DB), c.get("user").id)) });
  })
  // もう同じ名前で登録されていても失敗にしない (同じタグを別の端末でも登録したとき)
  .post("/", validate("json", tagBodySchema), async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;
    const { name } = c.req.valid("json");
    const now = new Date();
    // アイコンを選ぶ (外の有料の API を数秒まで待つ) 前に、登録が要るかを確かめる。確かめずに選ぶと、
    // もうあるタグや上限を超えた登録のたびに、使わないアイコンのために払って待たせる
    const before = await selectTags(db, userId);
    if (before.some((t) => t.name === name)) return c.json({ tags: withBrandIcons(before) });
    if (before.length >= TAG_MAX_REGISTERED) return c.json({ error: "TooManyTags" }, 409);
    const icon = await chooseTagIconFor(c.env, db, name);
    // 上限と名前の重なりの確認は insert と同じ文でもう一度行う (上の確認だけだと、同時に来た登録が両方通って上限を超える)。
    // insert ... select は、select する列をテーブル定義と同じ順に並べる (drizzle の制約)
    const [, tags] = await db.batch([
      db.insert(tag).select((qb) =>
        qb
          .select({
            id: sql<string>`${crypto.randomUUID()}`.as("id"),
            userId: sql<string>`${userId}`.as("user_id"),
            name: sql<string>`${name}`.as("name"),
            icon: sql<TagIcon>`${icon}`.as("icon"),
            createdAt: sql<number>`${now.getTime()}`.as("created_at"),
          })
          .from(sql`(select 1)`)
          .where(
            sql`(select count(*) from ${tag} where ${tag.userId} = ${userId}) < ${TAG_MAX_REGISTERED}
              and not ${tagNamed(userId, name)}`,
          ),
      ),
      selectTags(db, userId),
    ]);
    if (!tags.some((t) => t.name === name)) return c.json({ error: "TooManyTags" }, 409);
    return c.json({ tags: withBrandIcons(tags) });
  })
  // 板の版は進めない: 開いたままの別の画面は、一覧に無くなった id のタグを「タグなし」として見せ、次の保存では
  // サーバが外す (PUT の registeredTagId)。進めると、その画面の次の保存が断られて取り直すことになり、
  // 取り直した板で外れたタグが「別の場所での変更」に見え、その画面で消したばかりのセクションが戻ってくる
  .delete("/", validate("json", tagIdSchema), async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;
    const { id } = c.req.valid("json");
    const [, , tags] = await db.batch([
      db
        .update(memo)
        .set({ tagId: null })
        .where(and(eq(memo.userId, userId), eq(memo.tagId, id))),
      db.delete(tag).where(and(eq(tag.userId, userId), eq(tag.id, id))),
      selectTags(db, userId),
    ]);
    return c.json({ tags: withBrandIcons(tags) });
  })
  // セクションは id で指しているので書き換えない (板の版も進めない)
  .patch("/", validate("json", tagRenameSchema), async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;
    const { id, name } = c.req.valid("json");
    // アイコンを選ぶ前に、変えられるかを確かめる (理由は登録と同じ)
    const before = await selectTags(db, userId);
    const current = before.find((t) => t.id === id);
    if (!current) return c.json({ error: "TagNotFound" }, 404);
    if (current.name === name) return c.json({ tags: withBrandIcons(before) });
    if (before.some((t) => t.name === name)) return c.json({ error: "TagExists" }, 409);
    const icon = await chooseTagIconFor(c.env, db, name);
    // 上の確認からこの batch までに同じ名前のタグが作られていたら変えない (一意のインデックスの違反で失敗させない)
    const [, tags] = await db.batch([
      db
        .update(tag)
        .set({ name, icon })
        .where(and(eq(tag.userId, userId), eq(tag.id, id), sql`not ${tagNamed(userId, name)}`)),
      selectTags(db, userId),
    ]);
    const renamed = tags.find((t) => t.id === id);
    if (!renamed) return c.json({ error: "TagNotFound" }, 404);
    if (renamed.name !== name) return c.json({ error: "TagExists" }, 409);
    return c.json({ tags: withBrandIcons(tags) });
  });
