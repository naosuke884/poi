import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { boardTest, expectSaved } from "./board-api";

// 目印の文字。本文のどこに入ったかで、クリックした位置にカーソルが来たかを確かめる
const MARK = "★";

/**
 * クリックして目印を打つ場所: before の直後 (= at の直前)。
 * 続きの文字がある行の途中にする (カーソルが位置を取れなかったときの行き先はセクションの末尾なので、
 * 末尾をクリックする例ではそれと見分けられない)
 */
const cases: { name: string; source: string; before: string; at: string }[] = [
  {
    name: "箇条書きの続きの行",
    source: "- 買うもの\n  牛乳とパンと卵\n- 次の項目",
    before: "牛乳と",
    at: "パン",
  },
  {
    name: "引用の続きの行",
    source: "> 引用の一行目\n> 引用の二行目の文\n\n後ろの段落",
    before: "引用の二",
    at: "行目",
  },
  {
    name: "コードブロックの行",
    source: "```\nconst first = 1;\nconst second = 2;\n```\n\n後ろの段落",
    before: "const ",
    at: "second",
  },
  {
    name: "閉じていないコードブロックの行",
    source: "前の段落\n\n```\nconst first = 1;\nconst second = 2;",
    before: "const ",
    at: "first",
  },
  {
    name: "箇条書きの中でタブでインデントしたコードの行",
    source: "- 項目\n\n  ```\n\tconst first = 1;\n  const second = 2;\n  ```",
    before: "const ",
    at: "first",
  },
];

type CharPointArg = { label: string; before: string; at: string };

/**
 * 名前が label の要素の表示の中で、at が before の直後に現れる位置を探し、at の 1 文字目の左端の少し右の座標を返す
 * (そこを押すと、カーソルは at の直前に来る)。
 * e2e の型にはブラウザの DOM が無いので、ページ内で動かす処理は文字列で渡す (e2e/a11y.spec.ts と同じ)
 */
const CHAR_POINT = `({ label, before, at }) => {
  const root = document.querySelector('[aria-label="' + label + '"]');
  if (!root) throw new Error(label + " が無い");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const i = t.data.indexOf(before + at);
    if (i < 0) continue;
    const range = document.createRange();
    range.setStart(t, i + before.length);
    range.setEnd(t, i + before.length + 1);
    const rect = range.getBoundingClientRect();
    return { x: rect.left + rect.width * 0.25, y: rect.top + rect.height / 2 };
  }
  throw new Error(before + at + " が表示に無い");
}`;

describe("板: 表示中のメモのクリック", { session: "user" }, () => {
  for (const c of cases) {
    boardTest(
      `${c.name}をクリックすると、その位置にカーソルが来る`,
      async ({ api, app, browser, screen }) => {
        await api.reset([{ content: c.source }]);
        await app.open("/board");

        const view = screen.getByRole("group", "セクション 1 (Enter で編集)");
        await expect(view).toBeVisible();
        const point = await browser.evaluate<{ x: number; y: number }, CharPointArg>(CHAR_POINT, {
          label: "セクション 1 (Enter で編集)",
          before: c.before,
          at: c.at,
        });
        await browser.mouse.move(point.x, point.y);
        await browser.mouse.down();
        await browser.mouse.up();

        await expect(screen.getByRole("textbox", "セクション 1")).toBeFocused();
        await browser.keyboard.type(MARK);

        const i = c.source.indexOf(c.before + c.at) + c.before.length;
        const expected = c.source.slice(0, i) + MARK + c.source.slice(i);
        await expectSaved(api, screen, [expected]);
      },
    );
  }
});

describe("板: 表示中のチェックボックス", { session: "user" }, () => {
  boardTest(
    "チェックボックスを押すと、編集に切り替わらずにチェックが切り替わり、開き直しても残っている",
    async ({ api, app, screen }) => {
      await api.reset([{ content: "- [ ] 牛乳を買う\n- [ ] パンを買う" }]);
      await app.open("/board");

      const checkbox = (item: string) =>
        screen.getByRole("listitem").filter({ hasText: item }).getByRole("checkbox", "完了");
      await checkbox("パンを買う").tap();
      await expect(checkbox("パンを買う")).toBeChecked();
      await expect(screen.getByRole("group", "セクション 1 (Enter で編集)")).toBeVisible();
      await expectSaved(api, screen, ["- [ ] 牛乳を買う\n- [x] パンを買う"]);

      await app.open("/board");
      await expect(checkbox("パンを買う")).toBeChecked();
      await expect(checkbox("牛乳を買う")).not.toBeChecked();

      await checkbox("パンを買う").tap();
      await expect(checkbox("パンを買う")).not.toBeChecked();
      await expectSaved(api, screen, ["- [ ] 牛乳を買う\n- [ ] パンを買う"]);
    },
  );
});
