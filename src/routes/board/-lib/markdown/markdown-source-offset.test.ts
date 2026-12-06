// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { rehypeBlankLines } from "./markdown-blank-lines";
import { BOARD_REMARK_PLUGINS } from "./markdown-disable";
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

describe("箇条書きや引用の続きの行 (HAY-238)", () => {
  const paragraphs: [string, string][] = [
    ["箇条書き", "- a\n  Xy"],
    ["番号付き", "10. a\n    Xy"],
    ["チェックボックス", "- [ ] a\n      Xy"],
    ["引用", "> a\n> Xy"],
    ["入れ子の引用", "> > a\n> > Xy"],
    ["引用の中の箇条書き", "> - a\n>   Xy"],
    ["タブでインデントした箇条書き", "- a\n\tXy"],
    ["4 つ以上の空白の後の引用", "    > a\n    > Xy"],
  ];
  for (const [name, source] of paragraphs) {
    it(`${name}の続きの行は、クリックした文字の位置に戻る`, async () => {
      const node = textContaining(await renderLive(source), "Xy");
      expect(sourceOffsetAt(node, node.data.indexOf("X"), source)).toBe(source.indexOf("X"));
      expect(sourceOffsetAt(node, node.data.indexOf("y"), source)).toBe(source.indexOf("y"));
    });
  }

  it("同じ続きの行が並んでいても、クリックした項目の方に当たる", async () => {
    const source = "- a\n  X\n- a\n  X";
    const items = [...(await renderLive(source)).querySelectorAll("li")];
    const first = textContaining(items[0]!, "X");
    const second = textContaining(items[1]!, "X");
    expect(sourceOffsetAt(first, 0, source)).toBe(source.indexOf("X"));
    expect(sourceOffsetAt(second, 0, source)).toBe(source.lastIndexOf("X"));
  });

  const codeBlocks: [string, string][] = [
    ["箇条書きの中のコードブロック", "- a\n\n  ```\n  Pq\n  Rs\n  ```"],
    ["項目の直後に書いたコードブロック", "- a\n  ```\n  Pq\n  Rs\n  ```"],
    ["引用の中のコードブロック", "> ```py\n> Pq\n> Rs\n> ```"],
    ["引用の中の箇条書きの中のコードブロック", "> - a\n>\n>   ```\n>   Pq\n>   Rs\n>   ```"],
    ["空行を挟んだ引用の中のコードブロック", "> ```\n> Pq\n>\n> Rs\n> ```"],
    ["中身の行頭に空白がある、箇条書きの中のコードブロック", "- a\n\n  ```\n  Pq\n    Rs\n  ```"],
    [
      "中身の 1 行目にも空白がある、箇条書きの中のコードブロック",
      "- a\n\n  ```\n    Pq\n  > Rs\n  ```",
    ],
    ["中身の行頭に `>` がある、引用の中のコードブロック", "> ```\n> Pq\n> > Rs\n> ```"],
  ];
  for (const [name, source] of codeBlocks) {
    it(`${name}は、どの行の文字もその位置に戻る`, async () => {
      const node = textContaining(await renderLive(source), "Pq");
      for (const glyph of ["P", "q", "R", "s"]) {
        expect(sourceOffsetAt(node, node.data.indexOf(glyph), source)).toBe(source.indexOf(glyph));
      }
      // 1 行目の改行は、2 行目の行頭より前
      expect(sourceOffsetAt(node, node.data.indexOf("\n"), source)).toBe(source.indexOf("q") + 1);
    });
  }

  it("中身の行頭に箇条書きのインデントより深い空白があっても、その文字の位置に戻る", async () => {
    const source = "- a\n\n  ```\n  if x:\n      Rs\n  ```";
    const node = textContaining(await renderLive(source), "if x:");
    expect(sourceOffsetAt(node, node.data.indexOf("i"), source)).toBe(source.indexOf("i"));
    expect(sourceOffsetAt(node, node.data.indexOf("R"), source)).toBe(source.indexOf("R"));
  });

  it("1 行だけのコードブロックは、箇条書きの中でもその文字の位置に戻る", async () => {
    const source = "- a\n\n  ```\n  only\n  ```";
    const node = textContaining(await renderLive(source), "only\n");
    expect(sourceOffsetAt(node, 1, source)).toBe(source.indexOf("n"));
  });

  it("タブで区切った引用符が何重に続く行頭でも、すぐに続きの文字の位置に戻る", () => {
    const source = `> a\n${"\t>".repeat(32)}X`;
    const p = document.createElement("p");
    p.setAttribute("data-pos", `0-${source.length}`);
    p.textContent = "a\nX";
    expect(sourceOffsetAt(p.firstChild!, "a\nX".indexOf("X"), source)).toBe(source.indexOf("X"));
  });

  it("行頭ではない文字が挟まっていても、その先の文字へは飛ばない", () => {
    const source = `- a\n  ${">\t".repeat(32)}!X`;
    const li = document.createElement("li");
    li.setAttribute("data-pos", `0-${source.length}`);
    li.textContent = "a\nX";
    expect(sourceOffsetAt(li.firstChild!, "a\nX".indexOf("X"), source)).toBeNull();
  });

  it("箇条書きの中のコードブロックの 2 行目の高さは、その行になる", async () => {
    const source = "- a\n\n  ```\n  Pq\n  Rs\n  ```";
    const root = await renderLive(source);
    const restore = stubLineTops();
    try {
      expect(clientTopAtSourceOffset(root, source, source.indexOf("P"))).toBe(1000);
      expect(clientTopAtSourceOffset(root, source, source.indexOf("R"))).toBe(1020);
      // 2 行目のインデント (表示には無い) も、その行の高さ
      expect(clientTopAtSourceOffset(root, source, source.indexOf("R") - 1)).toBe(1020);
    } finally {
      restore();
    }
  });
});

describe("閉じていないコードブロック (HAY-244)", () => {
  const unclosed: [string, string][] = [
    ["文書の末尾で", "```\nPq\nRs"],
    ["箇条書きの中で", "- a\n\n  ```\n  Pq\n  Rs"],
    ["次の項目の前で", "- a\n\n  ```\n  Pq\n  Rs\n- b"],
    ["引用の中で", "> ```\n> Pq\n> Rs\n\nx"],
  ];
  for (const [name, source] of unclosed) {
    it(`${name}閉じていないコードブロックも、どの行の文字もその位置に戻る`, async () => {
      const node = textContaining(await renderLive(source), "Pq");
      for (const glyph of ["P", "q", "R", "s"]) {
        expect(sourceOffsetAt(node, node.data.indexOf(glyph), source)).toBe(source.indexOf(glyph));
      }
    });
  }

  it("閉じていないコードブロックの末尾は、最後の文字の直後に戻る", async () => {
    const source = "> ```\n> Pq\n> Rs\n\nx";
    const node = textContaining(await renderLive(source), "Pq");
    const afterLast = source.indexOf("s") + 1;
    expect(sourceOffsetAt(node, node.data.length - 1, source)).toBe(afterLast);
    expect(sourceOffsetAt(node, node.data.length, source)).toBe(afterLast);
  });

  it("1 行だけの閉じていないコードブロックも、その文字の位置に戻る", async () => {
    const source = "```\nPq";
    const node = textContaining(await renderLive(source), "Pq");
    expect(sourceOffsetAt(node, 1, source)).toBe(source.indexOf("q"));
  });
});

describe("タブでインデントしたコードの行 (HAY-245)", () => {
  const tabbed: [string, string][] = [
    ["箇条書きの中の 1 行目", "- a\n\n  ```\n\tPq\n  Rs\n  ```"],
    ["箇条書きの中の 2 行目", "- a\n\n  ```\n  Pq\n\tRs\n  ```"],
    ["タブを 2 つ重ねた箇条書きの中", "- a\n\n  ```\n\t\tPq\n  Rs\n  ```"],
    ["番号付きの項目の中", "1. a\n\n   ```\n\tPq\n   Rs\n   ```"],
    ["引用の中", "> ```\n>\tPq\n> Rs\n> ```"],
  ];
  for (const [name, source] of tabbed) {
    it(`${name}でタブでインデントしたコードの行も、その文字の位置に戻る`, async () => {
      const node = textContaining(await renderLive(source), "Pq");
      for (const glyph of ["P", "q", "R", "s"]) {
        expect(sourceOffsetAt(node, node.data.indexOf(glyph), source)).toBe(source.indexOf(glyph));
      }
    });
  }

  it("タブの残りの幅として表示された空白は、そのタブの位置に戻る", async () => {
    const source = "- a\n\n  ```\n\tPq\n  Rs\n  ```";
    const node = textContaining(await renderLive(source), "Pq");
    expect(node.data.startsWith("  Pq")).toBe(true);
    expect(sourceOffsetAt(node, 0, source)).toBe(source.indexOf("\t"));
    expect(sourceOffsetAt(node, 1, source)).toBe(source.indexOf("\t"));
  });
});

const mounted: { unmount: () => void; host: HTMLElement }[] = [];
afterEach(async () => {
  await act(async () => {
    for (const m of mounted) m.unmount();
  });
  for (const m of mounted) m.host.remove();
  mounted.length = 0;
});

/** needle を含むテキストノード */
function textContaining(root: ParentNode, needle: string): Text {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    if (t.data.includes(needle)) return t;
  }
  throw new Error(`text not found: ${needle}`);
}

/** テキストノード内の改行の数で行の上端を決める (jsdom にはレイアウトが無い) */
function stubLineTops(): () => void {
  const orig = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = function () {
    const text = this.startContainer.textContent ?? "";
    const line = text.slice(0, this.startOffset).split("\n").length - 1;
    const top = 1000 + line * 20;
    return {
      x: 0,
      y: top,
      top,
      left: 0,
      right: 8,
      bottom: top + 10,
      width: 8,
      height: 10,
      toJSON() {
        return {};
      },
    } as DOMRect;
  };
  return () => {
    Range.prototype.getBoundingClientRect = orig;
  };
}

/** MarkdownView と同じプラグインで描画した DOM (remark-breaks は改行を br に分ける) */
async function renderLive(source: string): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(
        Markdown,
        {
          remarkPlugins: BOARD_REMARK_PLUGINS,
          rehypePlugins: [rehypeSourcePositions, rehypeBlankLines, rehypeLinkLabels],
        },
        source,
      ),
    );
  });
  mounted.push({ unmount: () => root.unmount(), host });
  return host;
}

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
