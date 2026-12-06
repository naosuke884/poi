// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vite-plus/test";

import { BOARD_REMARK_PLUGINS } from "./markdown-disable";
import { rehypeSourcePositions } from "./markdown-source-offset";
import { setTaskChecked, taskItemStart } from "./markdown-task-toggle";

/** source を表示と同じ設定で描画し、n 番目 (0 始まり) のチェックボックスを checked にした元テキスト */
function check(source: string, n: number, checked: boolean): string | null {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(
    createElement(
      Markdown,
      { remarkPlugins: BOARD_REMARK_PLUGINS, rehypePlugins: [rehypeSourcePositions] },
      source,
    ),
  );
  const box = root.querySelectorAll('input[type="checkbox"]')[n];
  if (!box) throw new Error(`checkbox ${n} not found`);
  const start = taskItemStart(box);
  if (start === null) throw new Error("item position not found");
  return setTaskChecked(source, start, checked);
}

describe("表示のチェックボックスを押したときの元テキスト", () => {
  it("押した項目の [ ] だけを [x] にし、同じ文の項目が並んでいても他は変えない", () => {
    expect(check("- [ ] a\n- [ ] a\n- [ ] a", 1, true)).toBe("- [ ] a\n- [x] a\n- [ ] a");
  });

  it("[x] も [X] も外すと [ ] に戻す", () => {
    expect(check("- [x] a\n- [X] b", 0, false)).toBe("- [ ] a\n- [X] b");
    expect(check("- [x] a\n- [X] b", 1, false)).toBe("- [x] a\n- [ ] b");
  });

  it("番号付き・+・* の項目でも書き換える", () => {
    expect(check("1. [ ] a\n2. [ ] b", 1, true)).toBe("1. [ ] a\n2. [x] b");
    expect(check("1) [ ] a", 0, true)).toBe("1) [x] a");
    expect(check("+ [ ] a", 0, true)).toBe("+ [x] a");
    expect(check("*   [ ] a", 0, true)).toBe("*   [x] a");
  });

  it("入れ子の項目・空行で区切った項目・引用の中の項目でも、押したものを書き換える", () => {
    expect(check("- [ ] a\n  - [ ] b", 1, true)).toBe("- [ ] a\n  - [x] b");
    expect(check("- [ ] a\n  - [ ] b", 0, true)).toBe("- [x] a\n  - [ ] b");
    expect(check("- [ ] a\n\n- [ ] b", 1, true)).toBe("- [ ] a\n\n- [x] b");
    expect(check("> - [ ] a\n> - [ ] b", 1, true)).toBe("> - [ ] a\n> - [x] b");
  });

  it("記号だけの行の次の行に [ ] を書いた項目でも書き換える", () => {
    expect(check("-\n  [ ] a", 0, true)).toBe("-\n  [x] a");
    expect(check("> -\n>   [ ] a", 0, true)).toBe("> -\n>   [x] a");
  });

  it("コードブロックの中の - [ ] は数えず、その後ろの項目を書き換える", () => {
    expect(check("```\n- [ ] x\n```\n\n- [ ] a", 0, true)).toBe("```\n- [ ] x\n```\n\n- [x] a");
  });

  it("その位置にチェックボックスが無いか、すでにその状態なら何もしない (null)", () => {
    expect(setTaskChecked("- a", 0, true)).toBeNull();
    expect(setTaskChecked("- [x] a", 0, true)).toBeNull();
    expect(setTaskChecked("- [ ] a", 0, false)).toBeNull();
    expect(setTaskChecked("- [ ] a", 1, true)).toBeNull();
  });
});
