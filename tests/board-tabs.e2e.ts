import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { boardTest, expectSaved } from "./board-api";

describe("板: 複数のタブ", { session: "user" }, () => {
  boardTest(
    "2 つのタブで別々のセクションに書いても、どちらの内容も残る",
    async ({ api, app, browser, screen }) => {
      await api.reset([{ content: "一つ目のメモ" }, { content: "二つ目のメモ" }]);
      // どちらのタブも、相手が書く前の板を開いておく。後から書く方が戻ったときに板を取り直すか、古い板に重ねて保存するかは問わない
      await app.open("/board");
      await expect(screen.getByText("一つ目のメモ")).toBeVisible();
      const [first] = browser.tabs();
      const second = await browser.newTab();
      await browser.goto("/board");
      await expect(screen.getByText("二つ目のメモ")).toBeVisible();

      await first!.activate();
      // Enter で編集に切り替えると、カーソルはセクションの末尾に来る
      await screen.getByRole("group", "セクション 1 (Enter で編集)").press("Enter");
      await expect(screen.getByRole("textbox", "セクション 1")).toBeFocused();
      await browser.keyboard.type("をタブ 1 で書き足した");
      await expectSaved(api, screen, ["一つ目のメモをタブ 1 で書き足した", "二つ目のメモ"]);

      await second.activate();
      await screen.getByRole("group", "セクション 2 (Enter で編集)").press("Enter");
      await expect(screen.getByRole("textbox", "セクション 2")).toBeFocused();
      await browser.keyboard.type("をタブ 2 で書き足した");
      await expectSaved(api, screen, [
        "一つ目のメモをタブ 1 で書き足した",
        "二つ目のメモをタブ 2 で書き足した",
      ]);

      await app.open("/board");
      await expect(screen.getByText("一つ目のメモをタブ 1 で書き足した")).toBeVisible();
      await expect(screen.getByText("二つ目のメモをタブ 2 で書き足した")).toBeVisible();
    },
  );
});
