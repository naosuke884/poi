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
  // 表示は改行だけの `a\nb` だが、元テキストの続きの行にはインデントや `>` がある
  const cases: [string, string][] = [
    ["箇条書き", "- a\n  Xy"],
    ["番号付き", "10. a\n    Xy"],
    ["チェックボックス", "- [ ] a\n      Xy"],
    ["チェック済み", "- [x] a\n       Xy"],
    ["アスタリスク", "* a\n  Xy"],
    ["引用", "> a\n> Xy"],
    ["入れ子の引用", "> > a\n> > Xy"],
    ["引用の中の箇条書き", "> - a\n>   Xy"],
    ["タブでインデントした続きの行", "- a\n\tXy"],
  ];
  for (const [name, source] of cases) {
    it(`${name}の続きの行は、クリックした文字の位置に戻る`, () => {
      const root = render(source);
      const node = textContaining(root, "Xy");
      expect(sourceOffsetAt(node, node.data.indexOf("a"), source)).toBe(source.indexOf("a"));
      expect(sourceOffsetAt(node, node.data.indexOf("X"), source)).toBe(source.indexOf("X"));
      expect(sourceOffsetAt(node, node.data.indexOf("y"), source)).toBe(source.indexOf("y"));
      // 続きの行の改行そのものは、インデントの前 (その行の先頭ではない)
      const newline = node.data.indexOf("\n");
      expect(sourceOffsetAt(node, newline, source)).toBe(source.indexOf("\n"));
    });
  }

  it("タブで区切った引用符が続く行頭も飛ばして、続きの文字の位置に戻る", () => {
    const prefix = "\t>".repeat(32);
    const source = `> a\n${prefix}X`;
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

  it("同じ続きの行が並んでいても、クリックした項目の方に当たる", () => {
    const source = "- a\n  X\n- a\n  X";
    const items = [...render(source).querySelectorAll("li")];
    const first = textContaining(items[0]!, "X");
    const second = textContaining(items[1]!, "X");
    expect(sourceOffsetAt(first, first.data.indexOf("X"), source)).toBe(source.indexOf("X"));
    expect(sourceOffsetAt(second, second.data.indexOf("X"), source)).toBe(source.lastIndexOf("X"));
  });

  it("1 行目に強調があっても、続きの行の文字の位置に戻る", () => {
    const source = "- a *b*\n  Xy";
    const root = render(source);
    const node = textContaining(root, "Xy");
    expect(sourceOffsetAt(node, node.data.indexOf("X"), source)).toBe(source.indexOf("X"));
    expect(sourceOffsetAt(node, node.data.indexOf("y"), source)).toBe(source.indexOf("y"));
  });

  it("引用の中の段落を空けた 2 つ目は、その段落の位置に戻る", () => {
    const source = "> a\n>\n> X";
    const root = render(source);
    expect(offsetOf(root, "X", 0, source)).toBe(source.indexOf("X"));
  });

  it("行頭の記号が無い続きの行は、そのままの位置に戻る", () => {
    const source = "a\nX";
    expect(offsetOf(render(source), "a\nX", 2, source)).toBe(source.indexOf("X"));
  });

  it("箇条書きの中のコードブロックは、どの行の文字もその位置に戻る", () => {
    const source = "- a\n\n  ```\n  Pq\n  Rs\n  ```";
    const root = render(source);
    const node = textContaining(root, "Pq\nRs\n");
    for (const glyph of ["P", "q", "R", "s"]) {
      expect(sourceOffsetAt(node, node.data.indexOf(glyph), source)).toBe(source.indexOf(glyph));
    }
    // 1 行目の改行は、2 行目のインデントより前
    expect(sourceOffsetAt(node, node.data.indexOf("\n"), source)).toBe(source.indexOf("Pq") + 2);
  });

  it("項目の直後に書いたコードブロックも、2 行目の文字の位置に戻る", () => {
    const source = "- a\n  ```\n  Pq\n  Rs\n  ```";
    const node = textContaining(render(source), "Pq\nRs\n");
    expect(sourceOffsetAt(node, node.data.indexOf("R"), source)).toBe(source.indexOf("R"));
  });

  it("1 行だけのコードブロックは、箇条書きの中でもその文字の位置に戻る", () => {
    const source = "- a\n\n  ```\n  only\n  ```";
    const node = textContaining(render(source), "only\n");
    expect(sourceOffsetAt(node, 1, source)).toBe(source.indexOf("n"));
  });

  it("引用の中のコードブロックは、どの行の文字もその位置に戻る", () => {
    const source = "> ```js\n> const x = 1\n> const y = 2\n> ```";
    const node = textContaining(render(source), "const x = 1\nconst y = 2\n");
    expect(sourceOffsetAt(node, node.data.indexOf("x"), source)).toBe(source.indexOf("x"));
    expect(sourceOffsetAt(node, node.data.indexOf("y"), source)).toBe(source.indexOf("y"));
  });

  it("引用の中のコードブロックの空行の次の行も、その文字の位置に戻る", () => {
    const source = "> ```\n> Pq\n>\n> Rs\n> ```";
    const node = textContaining(render(source), "Pq");
    expect(sourceOffsetAt(node, node.data.indexOf("R"), source)).toBe(source.indexOf("R"));
  });

  it("箇条書きの中のコードは、行頭の空白や引用符を中身として残す", () => {
    const source = "- a\n\n  ```\n    Pq\n  > Rs\n  ```";
    const node = textContaining(render(source), "Pq");
    expect(node.data.startsWith("  Pq\n")).toBe(true);
    expect(sourceOffsetAt(node, node.data.indexOf("P"), source)).toBe(source.indexOf("P"));
    expect(sourceOffsetAt(node, node.data.indexOf(">"), source)).toBe(source.indexOf(">"));
    expect(sourceOffsetAt(node, node.data.indexOf("R"), source)).toBe(source.indexOf("R"));
  });

  it("箇条書きの中の引用の続きの行は、その文字の位置に戻る", () => {
    const source = "- a\n\n  > b\n  > Xy";
    const node = textContaining(render(source), "Xy");
    expect(sourceOffsetAt(node, node.data.indexOf("X"), source)).toBe(source.indexOf("X"));
  });

  it("4 つ以上の空白の後の引用の続きの行も、その文字の位置に戻る", async () => {
    // この板は codeIndented を無効にしているので、4 空白の後の `>` も引用になる (render は GFM のままなのでコードブロックになる)
    const source = "    > a\n    > Xy";
    const root = await renderLive(source);
    const node = textContaining(root, "Xy");
    expect(sourceOffsetAt(node, node.data.indexOf("X"), source)).toBe(source.indexOf("X"));
    expect(sourceOffsetAt(node, node.data.indexOf("y"), source)).toBe(source.indexOf("y"));
  });

  it("続きの行の高さは、その行の文字の位置になる", () => {
    const source = "- a\n  Xy";
    const root = render(source);
    const restore = stubLineTops();
    try {
      expect(clientTopAtSourceOffset(root, source, source.indexOf("a"))).toBe(1000);
      // 改行は 1 行目の端。その後のインデントと続きの文字は 2 行目
      expect(clientTopAtSourceOffset(root, source, source.indexOf("\n"))).toBe(1000);
      expect(clientTopAtSourceOffset(root, source, source.indexOf("\n") + 1)).toBe(1020);
      expect(clientTopAtSourceOffset(root, source, source.indexOf("y"))).toBe(1020);
    } finally {
      restore();
    }
  });

  it("箇条書きの中のコードブロックの 2 行目の高さは、その行になる", () => {
    const source = "- a\n\n  ```\n  Pq\n  Rs\n  ```";
    const root = render(source);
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

describe("表示と同じ改行 (remark-breaks) でも続きの行の位置に戻る (HAY-238)", () => {
  it("箇条書きと引用の続きの行", async () => {
    for (const source of ["- a\n  Xy", "> a\n> Xy", "- [ ] a\n      Xy", "> - a\n>   Xy"]) {
      const root = await renderLive(source);
      const node = textContaining(root, "Xy");
      expect(node.data).toBe("Xy");
      expect(sourceOffsetAt(node, 0, source)).toBe(source.indexOf("X"));
      expect(sourceOffsetAt(node, 1, source)).toBe(source.indexOf("y"));
    }
  });

  it("箇条書きや引用の中のコードブロック", async () => {
    const source = "> - a\n>\n>   ```\n>   Pq\n>   Rs\n>   ```";
    const root = await renderLive(source);
    const node = textContaining(root, "Pq\nRs\n");
    expect(sourceOffsetAt(node, node.data.indexOf("R"), source)).toBe(source.indexOf("R"));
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
