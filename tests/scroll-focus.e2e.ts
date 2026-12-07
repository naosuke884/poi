import { beforeEach, describe, test } from "@e2e-dev/web";
import type { Screen } from "e2e";
import { expect } from "e2e";

import { boardTest, type SeedSection, WORK } from "./board-api";

// スクロール位置とフォーカスの移り方。ルーターに任せている所 (「戻る」での高さの復元など) も含めて、実際のブラウザで確かめる。
// 高さを確かめる前には、そのページが本当にスクロールしていることも確かめる (スクロールできない短いページでは、
// 先頭に戻す処理が無くても高さは 0 のままで、何も確かめずに通ってしまう)

/** テストの browser fixture のうち使う所 (@e2e-dev/web は fixture の型を export しない) */
type Page = { evaluate(expression: string): Promise<unknown> };

/**
 * ページの中で式を評価し、数として返す。式は関数ではなく文字列で渡す: テストの tsconfig (tsconfig.node.json) は
 * DOM の型を読まないので、関数で書くと window や document が型検査を通らない
 */
const measure = async (browser: Page, expression: string) =>
  Number(await browser.evaluate(expression));

const scrollY = (browser: Page) => measure(browser, "Math.round(window.scrollY)");

const maxScrollY = (browser: Page) =>
  measure(browser, "document.documentElement.scrollHeight - window.innerHeight");

/** top (px。省くと下端) までスクロールし、その位置を返す */
async function scrollDown(browser: Page, top = Number.MAX_SAFE_INTEGER): Promise<number> {
  await browser.evaluate(`window.scrollTo({ top: ${top}, behavior: "instant" })`);
  const y = await scrollY(browser);
  expect(y, "ページがスクロールできるだけの高さが無い").toBeGreaterThan(300);
  return y;
}

function tallBoard(count: number, tagId: (i: number) => string | null = () => null): SeedSection[] {
  return Array.from({ length: count }, (_, i) => ({
    content: `メモ ${i + 1}\n\n二行目\n\n三行目`,
    tagId: tagId(i),
  }));
}

const h1 = (screen: Screen, name: string) => screen.getByRole("heading", name, { level: 1 });

/** ヘッダーのユーザーメニューから利用規約へ移る (アプリの中の移動) */
async function openTermsFromMenu(screen: Screen) {
  await screen.getByRole("button", "E2E Agent").tap();
  await screen.getByRole("menuitem", "利用規約").tap();
}

describe("スクロール位置とフォーカス", { session: "user" }, () => {
  beforeEach(async ({ browser }) => {
    await browser.setViewport({ width: 1280, height: 720 });
  });

  boardTest(
    "スクロールしたページからアプリの中で板へ移ると、板は先頭から見える",
    async ({ api, app, browser, screen }) => {
      await api.reset(tallBoard(30));
      await app.open("/docs/guide");
      await expect(h1(screen, "使い方とよくある質問")).toBeVisible();
      await scrollDown(browser);

      // ロゴでトップへ移ると、ログイン済みなので板へ移る。この移動ではルーターも先頭へ送るので、
      // BoardView の先頭へ戻す処理が無くても通る (このテストが押さえるのは、どちらかが先頭へ送ること)
      await screen.getByRole("link", "poi").tap();
      await expect(browser).toHaveURL("/board");
      await expect(screen.getByText("メモ 30")).toBeAttached();
      await expect(h1(screen, "板")).toBeFocused();
      expect(await maxScrollY(browser), "板がスクロールできるだけの高さが無い").toBeGreaterThan(
        300,
      );
      await expect.poll(() => scrollY(browser)).toBe(0);
    },
  );

  boardTest(
    "スクロールした板からほかのページへ移って「戻る」で板に戻ると、板は先頭から見える",
    async ({ api, app, browser, screen }) => {
      await api.reset(tallBoard(30));
      await app.open("/board");
      await expect(screen.getByText("メモ 30")).toBeAttached();
      await scrollDown(browser);

      await openTermsFromMenu(screen);
      await expect(h1(screen, "利用規約")).toBeFocused();
      // 移った先も先頭のままにしない (先頭のまま戻ると、板が先頭に戻らなくても 0 に見えることがある)
      await scrollDown(browser);

      await browser.back();
      await expect(browser).toHaveURL("/board");
      await expect(h1(screen, "板")).toBeFocused();
      await expect.poll(() => scrollY(browser)).toBe(0);
    },
  );

  boardTest("板で絞り込みを変えると、先頭から見える", async ({ api, app, browser, screen }) => {
    await api.reset();
    const work = await api.registerTag(WORK);
    // 絞り込んだ後の並びも画面より長くする (短いと、先頭に戻す処理が無くても高さが 0 に詰まる)
    await api.replace(tallBoard(30, (i) => (i === 0 ? null : work)));
    await app.open("/board");
    await expect(screen.getByText("メモ 30")).toBeAttached();
    // 下端ではなく途中まで: 絞り込みで 1 つ減った並びでも、同じ高さまでスクロールできるように
    const before = await scrollDown(browser, (await maxScrollY(browser)) / 2);

    const filters = screen.getByRole("group", "タグで絞り込む");
    await filters.getByRole("button", WORK).tap();
    await expect(filters.getByRole("button", WORK, { pressed: true })).toBeVisible();
    await expect(screen.getByText("メモ 1", { exact: true })).toBeHidden();
    expect(
      await maxScrollY(browser),
      "絞り込んだ後の並びが、元の高さまでスクロールできるだけの長さが無い",
    ).toBeGreaterThanOrEqual(before);
    await expect.poll(() => scrollY(browser)).toBe(0);
  });

  test("文書のページは、リンクで移って「戻る」と前の高さに戻る", async ({
    app,
    browser,
    screen,
  }) => {
    await app.open("/terms");
    await expect(h1(screen, "利用規約")).toBeVisible();
    const before = await scrollDown(browser);

    await screen.getByRole("main").getByRole("link", "プライバシーポリシー").last().tap();
    await expect(h1(screen, "プライバシーポリシー")).toBeFocused();
    await expect.poll(() => scrollY(browser)).toBe(0);

    await browser.back();
    await expect(h1(screen, "利用規約")).toBeFocused();
    await expect.poll(() => scrollY(browser)).toBe(before);
  });

  boardTest(
    "アプリの中のリンクと「戻る」でページを移ると、移った先の h1 にフォーカスが移る",
    async ({ api, app, browser, screen }) => {
      await api.reset();
      await app.open("/board");
      await expect(screen.getByRole("button", "セクションを追加")).toBeVisible();

      await openTermsFromMenu(screen);
      await expect(h1(screen, "利用規約")).toBeFocused();

      await screen.getByRole("main").getByRole("link", "プライバシーポリシー").first().tap();
      await expect(h1(screen, "プライバシーポリシー")).toBeFocused();

      await browser.back();
      await expect(h1(screen, "利用規約")).toBeFocused();

      await browser.back();
      await expect(h1(screen, "板")).toBeFocused();
    },
  );

  test("最初の Tab でスキップリンクが見え、Enter で本文にフォーカスが移る", async ({
    app,
    browser,
    screen,
  }) => {
    await app.open("/terms");
    await expect(h1(screen, "利用規約")).toBeVisible();
    const skipLink = screen.getByRole("link", "本文へ移動");
    const skipLinkBottom = () =>
      measure(
        browser,
        "Math.round(document.querySelector('a[href=\"#main\"]').getBoundingClientRect().bottom)",
      );
    // Tab の前は画面の外にある
    expect(await skipLinkBottom()).toBeLessThanOrEqual(0);

    await browser.keyboard.press("Tab");
    await expect(skipLink).toBeFocused();
    await expect.poll(skipLinkBottom).toBeGreaterThan(0);

    await browser.keyboard.press("Enter");
    await expect(screen.getByRole("main")).toBeFocused();
  });
});
