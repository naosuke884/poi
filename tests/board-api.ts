import { test } from "@e2e-dev/web";
import type { App, Screen } from "e2e";
import { expect } from "e2e";

// 前提を画面で作らないのは、どのテストも確かめたい操作の手前を短く、同じ状態から始めるため。
// 結果を画面の文字だけで見ないのは、表示は空白や改行をまとめてしまい、本文のどこが変わったかを見分けられないため

// テストで使うタグの名前。実行ごとに変えないのは、新しい名前の登録のたびにアイコンを選ぶ外の API を呼ぶため
export const WORK = "仕事";
export const SHOPPING = "買い物";

type CookieSource = { cookies(): Promise<{ name: string; value: string }[]> };

export type SeedSection = { content: string; tagId?: string | null };

type StoredSection = { content: string; tagId: string | null };
type Board = { userId: string; revision: string | null; sections: StoredSection[] };
type Tags = { tags: { id: string; name: string }[] };

export type BoardApi = ReturnType<typeof boardApi>;

export function boardApi(app: App, browser: CookieSource) {
  const call = async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const cookie = (await browser.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
    const res = await fetch(new URL(path, app.baseUrl), {
      method: init.method ?? "GET",
      headers: { cookie, "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    expect(res.ok, `${init.method ?? "GET"} ${path}: ${res.status}`).toBe(true);
    return res.json() as Promise<unknown>;
  };
  const board = () => call("/api/board") as Promise<Board>;

  const sections = async (): Promise<StoredSection[]> =>
    (await board()).sections.map(({ content, tagId }) => ({ content, tagId }));

  const contents = async (): Promise<string[]> => (await sections()).map((s) => s.content);

  const replace = async (next: SeedSection[]): Promise<void> => {
    const { userId, revision } = await board();
    await call("/api/board", {
      method: "PUT",
      body: {
        userId,
        revision,
        sections: next.map((s) => ({ id: null, content: s.content, tagId: s.tagId ?? null })),
      },
    });
  };

  /**
   * タグも消すのは、タグは板を空にしても残り、消さずに実行ごとに違う名前で登録すると、
   * そのうち登録できる数の上限に当たるため
   */
  const reset = async (next: SeedSection[] = []): Promise<void> => {
    const { tags } = (await call("/api/tags")) as Tags;
    for (const { id } of tags) await call("/api/tags", { method: "DELETE", body: { id } });
    await replace(next);
  };

  const registerTag = async (name: string): Promise<string> => {
    const { tags } = (await call("/api/tags", { method: "POST", body: { name } })) as Tags;
    const tag = tags.find((t) => t.name === name);
    if (!tag) throw new Error(`タグ「${name}」が登録されていない`);
    return tag.id;
  };

  return { sections, contents, replace, reset, registerTag };
}

export const boardTest = test.extend<{ api: BoardApi }>({
  api: async ({ app, browser }, use) => {
    await use(boardApi(app, browser));
  },
});

/**
 * 「保存済み」だけを待たないのは、打った直後はまだ保存の予約前で、前の「保存済み」が見えたままのことがあるため。
 * 画面の「保存済み」も待つのは、サーバに届いてから返事を受け取るまでの間に開き直すと、未保存の確認が出るため
 */
export async function expectSaved(api: BoardApi, screen: Screen, expected: string[]) {
  await expect.poll(() => api.contents(), { timeout: 10_000 }).toEqual(expected);
  await expect(screen.getByText("保存済み", { exact: true }).first()).toBeVisible();
}
