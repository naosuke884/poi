import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { boardTest, expectSaved, SHOPPING, WORK } from "./board-api";

describe("板: タグ", { session: "user" }, () => {
  boardTest(
    "タグを付けると、絞り込みのボタンでそのタグのメモとタグなしのメモを分けて見られる",
    async ({ api, app, screen }) => {
      await api.reset([{ content: "仕事のメモ" }, { content: "買い物のメモ" }]);
      await app.open("/board");

      await screen.getByRole("button", "セクション 1 のタグを選ぶ").tap();
      const search = screen.getByRole("textbox", "タグを探すか、新しく作る");
      await search.fill(WORK);
      await search.press("Enter");
      await expect(screen.getByRole("button", `${WORK} (セクション 1 のタグを選ぶ)`)).toBeVisible();
      await expect
        .poll(async () => (await api.sections()).map((s) => s.tagId !== null), { timeout: 10_000 })
        .toEqual([true, false]);
      await expectSaved(api, screen, ["仕事のメモ", "買い物のメモ"]);

      // 開き直しても、付けたタグで絞り込める (付けたタグが保存されていることを確かめる)
      await app.open("/board");
      const filters = screen.getByRole("group", "タグで絞り込む");
      await expect(filters.getByRole("button", "すべて", { pressed: true })).toBeVisible();

      await filters.getByRole("button", WORK).tap();
      await expect(filters.getByRole("button", WORK, { pressed: true })).toBeVisible();
      await expect(screen.getByText("仕事のメモ")).toBeVisible();
      await expect(screen.getByText("買い物のメモ")).toBeHidden();

      await filters.getByRole("button", "タグなし").tap();
      await expect(screen.getByText("買い物のメモ")).toBeVisible();
      await expect(screen.getByText("仕事のメモ")).toBeHidden();

      await filters.getByRole("button", "すべて").tap();
      await expect(screen.getByText("仕事のメモ")).toBeVisible();
      await expect(screen.getByText("買い物のメモ")).toBeVisible();
    },
  );

  boardTest(
    "タグを付けたら、開き直さずにすぐそのタグのボタンで絞り込める",
    async ({ api, app, screen }) => {
      await api.reset([{ content: "仕事のメモ" }, { content: "買い物のメモ" }]);
      await app.open("/board");

      await screen.getByRole("button", "セクション 1 のタグを選ぶ").tap();
      const search = screen.getByRole("textbox", "タグを探すか、新しく作る");
      await search.fill(WORK);
      await search.press("Enter");
      await expect(screen.getByRole("button", `${WORK} (セクション 1 のタグを選ぶ)`)).toBeVisible();

      const filters = screen.getByRole("group", "タグで絞り込む");
      await filters.getByRole("button", WORK).tap();
      await expect(filters.getByRole("button", WORK, { pressed: true })).toBeVisible();
      await expect(screen.getByText("仕事のメモ")).toBeVisible();
      await expect(screen.getByText("買い物のメモ")).toBeHidden();
    },
  );

  boardTest(
    "再読み込みしても、選んでいた絞り込みのタブで開く",
    async ({ api, app, browser, screen }) => {
      await api.reset();
      const work = await api.registerTag(WORK);
      const shopping = await api.registerTag(SHOPPING);
      await api.replace([
        { content: "仕事のメモ", tagId: work },
        { content: "買い物のメモ", tagId: shopping },
      ]);
      await app.open("/board");

      const filters = screen.getByRole("group", "タグで絞り込む");
      await filters.getByRole("button", SHOPPING).tap();
      await expect(filters.getByRole("button", SHOPPING, { pressed: true })).toBeVisible();
      await browser.reload();
      await expect(filters.getByRole("button", SHOPPING, { pressed: true })).toBeVisible();
      await expect(screen.getByText("買い物のメモ")).toBeVisible();
      await expect(screen.getByText("仕事のメモ")).toBeHidden();

      // 選んでいたタグのメモが無くなっていても、そのタブで開く
      await api.replace([{ content: "仕事のメモ", tagId: work }]);
      await browser.reload();
      await expect(filters.getByRole("button", SHOPPING, { pressed: true })).toBeVisible();
      await expect(screen.getByText("仕事のメモ")).toBeHidden();
    },
  );
});
