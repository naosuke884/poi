import type { Element, Root } from "hast";
import { toHtml } from "hast-util-to-html";
import { visit } from "unist-util-visit";
import { describe, expect, it } from "vite-plus/test";

import { toSafeHast } from "./pipeline";

/** source の 1 つ目のリンクの href */
function hrefOf(source: string): unknown {
  let link: Element | undefined;
  visit(toSafeHast(source), "element", (node: Element) => {
    if (node.tagName === "a" && !link) link = node;
  });
  if (!link) throw new Error(`link not found: ${source}`);
  return link.properties.href;
}

const elements = (tree: Root) => {
  const names: string[] = [];
  visit(tree, "element", (node: Element) => {
    names.push(node.tagName);
  });
  return names;
};

describe("表示用の hast にするときの安全のための既定 (react-markdown 10 と同じ)", () => {
  it("javascript: などのリンク先は空にする", () => {
    expect(hrefOf("[a](javascript:alert(1))")).toBe("");
    expect(hrefOf("[a](JavaScript:alert(1))")).toBe("");
    expect(hrefOf("[a](data:text/html,x)")).toBe("");
    expect(hrefOf("[a](vbscript:x)")).toBe("");
  });

  it("http(s)・mailto などのリンク先と、相対のリンク先はそのまま", () => {
    expect(hrefOf("[a](https://example.com/a?b=c#d)")).toBe("https://example.com/a?b=c#d");
    expect(hrefOf("[a](http://example.com)")).toBe("http://example.com");
    expect(hrefOf("[a](mailto:a@example.com)")).toBe("mailto:a@example.com");
    expect(hrefOf("<https://example.com>")).toBe("https://example.com");
    expect(hrefOf("[a](/board)")).toBe("/board");
    // : が ? # / より後ろなら、それはプロトコルではない
    expect(hrefOf("[a](a/b:c)")).toBe("a/b:c");
    expect(hrefOf("[a](?q=a:b)")).toBe("?q=a:b");
    expect(hrefOf("[a](#x:y)")).toBe("#x:y");
  });

  it("HTML の記法を無効にしていなくても、書いた HTML は要素にせず文字として残す", () => {
    // 板の設定 (BOARD_MARKDOWN_DISABLED) は HTML を構文ごと無効にするので、ここでは何も無効にしない
    const tree = toSafeHast("<b>raw</b> と <i>x</i>\n\n<div>block</div>", {
      remark: [],
      rehype: [],
    });
    expect(elements(tree)).not.toContain("b");
    expect(elements(tree)).not.toContain("div");
    expect(toHtml(tree)).toContain("&#x3C;b>raw&#x3C;/b>");
    expect(toHtml(tree)).toContain("&#x3C;div>block&#x3C;/div>");
  });
});
