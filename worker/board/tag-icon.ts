import { TAG_BRAND_ICONS, TAG_ICON_FALLBACK, TAG_ICONS, type TagIcon } from "@shared/constants";
import { eq } from "drizzle-orm";

import type { Db } from "../db";
import { tagIcon } from "./schema";

// Jev (TypeSafe の分類モデル。https://typesafe.ai) に、タグの名前に合うアイコンを TAG_ICONS から 1 つ選ばせる。
// 文章を書かせず、候補から選んだものと確からしさだけが返るので、速くて安い (1 回 4,000 トークンほど。0.5 秒ほどで返る)
const JEV_URL = "https://api.typesafe.ai/v1/systemone";
// 登録はこれを待ってから返すので、長くは待たない (間に合わなければ TAG_ICON_FALLBACK)
const TIMEOUT_MS = 3_000;
// これより自信の無い選択は使わない (どれとも言いがたい名前に、それらしくないアイコンを付けない)。
// 候補が多く確からしさが割れやすいので低めにしている (React → コンポーネントが 0.37、Vim → ターミナルが 0.43)
const MIN_CONFIDENCE = 0.35;

const TASK =
  "メモアプリのタグの名前から、そのタグに付けるアイコンとして最もふさわしいものを選ぶ。どれにも当てはまらなければ other";

/** キャッシュ (tag_icon) のキー。大文字と小文字や前後の空白だけが違う名前には、同じアイコンを付ける */
export function tagIconKey(name: string): string {
  return name.trim().toLowerCase();
}

/** 名前が TAG_BRAND_ICONS のキーと一致するタグのロゴ。一致しなければ undefined */
export function brandIcon(name: string): TagIcon | undefined {
  const key = tagIconKey(name);
  return Object.hasOwn(TAG_BRAND_ICONS, key)
    ? TAG_BRAND_ICONS[key as keyof typeof TAG_BRAND_ICONS]
    : undefined;
}

/**
 * 登録済みのタグの一覧を返す前に、名前がブランドと一致するタグのアイコンをロゴにする。
 * DB の icon を書き換えないのは、対応表にブランドを足すたびに登録済みの行を直す migration が要るため。
 * 一覧を返す経路が 1 つでもこれを通らないと、その返事で画面のアイコンが元に戻る
 */
export function withBrandIcons<T extends { name: string; icon: TagIcon }>(tags: T[]): T[] {
  return tags.map((t) => {
    const icon = brandIcon(t.name);
    return icon === undefined ? t : { ...t, icon };
  });
}

/**
 * タグの名前に合うアイコン。名前が TAG_BRAND_ICONS のキーと一致すればそのロゴ (Jev に問い合わせず、キャッシュもしない)。
 * 一度 Jev が答えた名前 (tagIconKey が同じもの) は、問い合わせずに前の答えを使う。
 * キーが無い・通信できない・答えが使えないときは TAG_ICON_FALLBACK (例外は投げない:
 * アイコンが選べなくても、タグの登録は失敗させない)。このときはキャッシュしない (一時的な失敗の other を
 * 残すと、その名前はずっと other のままになる)。
 * 送るのはタグの名前だけ。名前はメモの中身と同じく利用者のものなので、ログには出さない
 */
export async function chooseTagIcon(
  db: Db,
  name: string,
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<TagIcon> {
  // 一覧を返すときにもロゴにする (withBrandIcons) が、ここでも見るのは、ロゴになる名前のために Jev に払って待たないため。
  // キャッシュより先に見る (キャッシュにある名前は、そのアイコンが TAG_ICONS から消えない限り聞き直さない)
  const brand = brandIcon(name);
  if (brand !== undefined) return brand;
  const key = tagIconKey(name);
  const cached = await db
    .select({ icon: tagIcon.icon })
    .from(tagIcon)
    .where(eq(tagIcon.name, key))
    .get();
  if (cached && Object.hasOwn(TAG_ICONS, cached.icon)) return cached.icon;
  const icon = await askJev(key, apiKey, fetcher);
  if (icon === null) return TAG_ICON_FALLBACK;
  // 書き足すだけ (onConflictDoNothing) にしないのは、TAG_ICONS から外したアイコンが残っていて聞き直したとき、
  // 新しい答えで置き換えるため。同じ名前の問い合わせが同時に来たときは後から書いた方が残る (どちらも Jev の答え)
  await db
    .insert(tagIcon)
    .values({ name: key, icon })
    .onConflictDoUpdate({ target: tagIcon.name, set: { icon } });
  return icon;
}

/** Jev の答え。答えが得られなかった (キーが無い・通信の失敗・時間切れ・使えない答え) ときは null */
async function askJev(
  name: string,
  apiKey: string | undefined,
  fetcher: typeof fetch,
): Promise<TagIcon | null> {
  if (!apiKey) return null;
  try {
    const res = await fetcher(JEV_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: "jev-latest",
        state: "",
        questions: {
          icon: { type: "choice", instructions: { task: TASK, tag: name }, criteria: TAG_ICONS },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const answer = ((await res.json()) as { answers?: Record<string, unknown> }).answers?.icon as
      | { type?: unknown; choice?: unknown; confidence?: unknown }
      | undefined;
    if (answer?.type !== "choice" || typeof answer.choice !== "string") return null;
    if (!Object.hasOwn(TAG_ICONS, answer.choice)) return null;
    // 自信の無い選択は、Jev が答えた結果なのでキャッシュする (聞き直しても割れたままになりやすい)
    if (typeof answer.confidence === "number" && answer.confidence < MIN_CONFIDENCE) {
      return TAG_ICON_FALLBACK;
    }
    return answer.choice as TagIcon;
  } catch {
    return null;
  }
}
