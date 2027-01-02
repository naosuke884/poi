import { TAG_BRAND_ICONS, TAG_ICON_FALLBACK, TAG_ICONS, type TagIcon } from "@shared/constants";
import { eq } from "drizzle-orm";

import type { Db } from "../db";
import { tagIcon } from "./schema";

const JEV_URL = "https://api.typesafe.ai/v1/systemone";
// 登録はこれを待ってから返すので、長くは待たない (間に合わなければ TAG_ICON_FALLBACK)
const TIMEOUT_MS = 3_000;
// これより自信の無い選択は使わない (どれとも言いがたい名前に、それらしくないアイコンを付けない)。
// 候補が多く確からしさが割れやすいので低めにしている (React → コンポーネントが 0.37、Vim → ターミナルが 0.43)
const MIN_CONFIDENCE = 0.35;

const TASK =
  "メモアプリのタグの名前から、そのタグに付けるアイコンとして最もふさわしいものを選ぶ。どれにも当てはまらなければ other";

export function tagIconKey(name: string): string {
  return name.trim().toLowerCase();
}

export function brandIcon(name: string): TagIcon | undefined {
  const key = tagIconKey(name);
  return Object.hasOwn(TAG_BRAND_ICONS, key)
    ? TAG_BRAND_ICONS[key as keyof typeof TAG_BRAND_ICONS]
    : undefined;
}

/**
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
 * 例外を投げないのは、アイコンが選べなくてもタグの登録は失敗させないため。そのときの TAG_ICON_FALLBACK を
 * キャッシュしないのは、一時的な失敗の other を残すと、その名前はずっと other のままになるため。
 * 名前をログに出さないのは、メモの中身と同じく利用者のものだから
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
  // 新しい答えで置き換えるため
  await db
    .insert(tagIcon)
    .values({ name: key, icon })
    .onConflictDoUpdate({ target: tagIcon.name, set: { icon } });
  return icon;
}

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
