import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { boardTest, expectSaved, SHOPPING, WORK } from "./board-api";

describe("板: セクションの削除", { session: "user" }, () => {
  boardTest("セクションを削除しても、「元に戻す」で戻せる", async ({ api, app, screen }) => {
    await api.reset([{ content: "残すメモ" }, { content: "消すメモ" }]);
    await app.open("/board");
    await expect(screen.getByText("消すメモ")).toBeVisible();

    await screen.getByRole("button", "セクション 2 を削除").tap();
    await expect(screen.getByText("消すメモ")).toBeHidden();
    await expectSaved(api, screen, ["残すメモ"]);

    await screen.getByRole("button", "元に戻す").tap();
    await expect(screen.getByText("消すメモ")).toBeVisible();
    await expectSaved(api, screen, ["残すメモ", "消すメモ"]);
  });

  boardTest(
    "絞り込み中に「元に戻す」と「すべて」に切り替わり、戻したメモのタグのボタンも出る",
    async ({ api, app, screen }) => {
      await api.reset();
      const work = await api.registerTag(WORK);
      const shopping = await api.registerTag(SHOPPING);
      await api.replace([
        { content: "仕事のメモ", tagId: work },
        { content: "買い物のメモ", tagId: shopping },
      ]);
      await app.open("/board");
      const filters = screen.getByRole("group", "タグで絞り込む");

      await filters.getByRole("button", WORK).tap();
      await screen.getByRole("button", "セクション 1 を削除").tap();
      await expect(screen.getByText("仕事のメモ")).toBeHidden();
      // 「仕事」の絞り込みのまま戻さないのは、タグのボタンは押したときにしか隠れず、隠れたボタンが戻ることを確かめられないため
      await filters.getByRole("button", SHOPPING).tap();
      await expect(screen.getByText("買い物のメモ")).toBeVisible();
      await expect(filters.getByRole("button", WORK)).toBeHidden();

      await screen.getByRole("button", "元に戻す").tap();
      await expect(filters.getByRole("button", "すべて", { pressed: true })).toBeVisible();
      await expect(screen.getByText("仕事のメモ")).toBeVisible();
      await expect(screen.getByText("買い物のメモ")).toBeVisible();
      await expect(filters.getByRole("button", WORK)).toBeVisible();
      await expectSaved(api, screen, ["仕事のメモ", "買い物のメモ"]);

      // 削除が保存される前に戻すこともあるので、戻した後の保存は開き直して確かめる
      await app.open("/board");
      await expect(screen.getByText("仕事のメモ")).toBeVisible();
      await expect(screen.getByText("買い物のメモ")).toBeVisible();
      await expect(filters.getByRole("button", WORK)).toBeVisible();
    },
  );
});
