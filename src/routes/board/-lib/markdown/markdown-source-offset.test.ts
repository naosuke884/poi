// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, it } from "vite-plus/test";

import { rehypeBlankLines } from "./markdown-blank-lines";
import { rehypeLinkLabels } from "./markdown-link-labels";
import {
  clientTopAtSourceOffset,
  rehypeSourcePositions,
  sourceOffsetAt,
  sourceOffsetAtPoint,
} from "./markdown-source-offset";

/** source を react-markdown で描画し (data-pos 付き)、DOM にして返す */
function render(source: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(
    createElement(
      Markdown,
      {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [rehypeSourcePositions, rehypeBlankLines, rehypeLinkLabels],
      },
      source,
    ),
  );
  return root;
}

/** 表示上の文字列 text の中の offset 文字目 (を含むテキストノード) から元テキストの位置を引く */
function offsetOf(root: HTMLElement, text: string, offset: number, source: string): number | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    if (t.data === text) return sourceOffsetAt(t, offset, source);
  }
  throw new Error(`text not found: ${text}`);
}

describe("sourceOffsetAt", () => {
  it("見出しや項目の記号を飛ばして元テキストの位置に戻す", () => {
    const source = "# 見出し\n\n- 項目";
    const root = render(source);
    expect(offsetOf(root, "見出し", 1, source)).toBe(source.indexOf("出"));
    expect(offsetOf(root, "項目", 2, source)).toBe(source.length);
  });

  it("記号と同じ文字が本文にあっても、記号の中には当たらない", () => {
    const ol = "1. 1";
    expect(offsetOf(render(ol), "1", 0, ol)).toBe(3);
    const ten = "10. 0";
    expect(offsetOf(render(ten), "0", 1, ten)).toBe(5);
  });

  it("同じ文字列が繰り返されていても、クリックした方に当たる", () => {
    const source = "- aa\n- aa";
    const root = render(source);
    const texts = [...root.querySelectorAll("li")].map((li) => li.firstChild as Text);
    expect(sourceOffsetAt(texts[0]!, 1, source)).toBe(3);
    expect(sourceOffsetAt(texts[1]!, 1, source)).toBe(8);
  });

  it("強調の中のテキストも辿れる", () => {
    const source = "前 **太字** 後";
    const root = render(source);
    expect(offsetOf(root, "太字", 1, source)).toBe(source.indexOf("字"));
    expect(offsetOf(root, " 後", 2, source)).toBe(source.length);
  });

  it("文字の間ではなく要素そのものに当たったら、その前にある本文の終わり (前に無ければ要素の先頭)", () => {
    const source = "前 **太字** 後";
    const p = render(source).querySelector("p")!;
    expect(sourceOffsetAt(p, 2, source)).toBe(source.indexOf("字") + 1);
    expect(sourceOffsetAt(p, 0, source)).toBe(0);
  });

  it("対応が取れなければ null", () => {
    const outside = document.createElement("div");
    outside.textContent = "範囲の外";
    expect(sourceOffsetAt(outside.firstChild!, 0, "範囲の外")).toBeNull();

    const source = "- 項目";
    const root = render(source);
    expect(offsetOf(root, "項目", 0, "- 別の文")).toBeNull();
    const broken = root.querySelector("li")!;
    broken.setAttribute("data-pos", "x-y");
    expect(offsetOf(root, "項目", 0, source)).toBeNull();
  });

  it("表示を縮めたリンクの後ろの文字も元テキストの位置に戻せる", () => {
    const source = "前 https://example.com/%E6%9D%B1%E4%BA%AC 後ろ";
    const root = render(source);
    expect(offsetOf(root, " 後ろ", 2, source)).toBe(source.indexOf("ろ"));
  });

  it("コードブロックの中の文字は、1 行目の ``` と言語名を飛ばした位置に戻す", () => {
    const source = "```js\njs\n```";
    expect(offsetOf(render(source), "js\n", 1, source)).toBe(source.indexOf("\n") + 2);
  });

  it("表のセルの中の文字も元テキストの位置に戻せる", () => {
    const source = "| a | b |\n| - | - |\n| b | a |";
    expect(offsetOf(render(source), "a", 0, source)).toBe(2);
    const cells = [...render(source).querySelectorAll("td")].map((td) => td.firstChild as Text);
    expect(sourceOffsetAt(cells[1]!, 0, source)).toBe(source.lastIndexOf("a"));
  });

  it("縮めたリンクの中に当たったら、リンクの先頭", () => {
    const source = "前 https://example.com/a 後";
    const root = render(source);
    expect(offsetOf(root, "/a", 1, source)).toBe(source.indexOf("https"));
  });
});

describe("末尾の空行 (rehypeBlankLines が最後に足す空き)", () => {
  // jsdom にはレイアウトが無いので、空きの位置と高さ (1 行 20px が 3 行) を与える
  const source = "上\n\n\n";
  function setup() {
    const root = render(source);
    const spacer = root.querySelector<HTMLElement>("[data-trailing-blank-lines]")!;
    spacer.getBoundingClientRect = () => ({ top: 100, height: 60 }) as DOMRect;
    return { root, spacer };
  }

  it("空きの中の行の位置は、その行の高さに描かれているものとして返す", () => {
    const { root } = setup();
    expect(clientTopAtSourceOffset(root, source, 2)).toBe(100);
    expect(clientTopAtSourceOffset(root, source, 3)).toBe(120);
    expect(clientTopAtSourceOffset(root, source, 4)).toBe(140);
  });

  it("空きを押したら、押した高さの空行の先頭の位置", () => {
    const { root, spacer } = setup();
    const original = document.elementFromPoint;
    document.elementFromPoint = () => spacer;
    try {
      expect(sourceOffsetAtPoint(root, 0, 105, source)).toBe(2);
      expect(sourceOffsetAtPoint(root, 0, 125, source)).toBe(3);
      expect(sourceOffsetAtPoint(root, 0, 159, source)).toBe(4);
    } finally {
      document.elementFromPoint = original;
    }
  });
});
