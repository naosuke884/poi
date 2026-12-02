import { describe, expect, it } from "vite-plus/test";

import { sectionMarkdownParser, urlHref } from "./section-markdown";

/** source を編集中の parser で読んだときに出てくるノード名 */
const nodeNames = (source: string) => {
  const names = new Set<string>();
  sectionMarkdownParser.parse(source).iterate({ enter: (node) => void names.add(node.name) });
  return names;
};

describe("編集中の Markdown の解析は表示と同じ記法を読む", () => {
  it("``` の中の見出し・箇条書き・URL はコードの一部で、装飾の対象にしない", () => {
    const names = nodeNames("```\n# a\n- b\nhttps://example.com\n```");
    expect(names).toContain("FencedCode");
    expect(names).not.toContain("ATXHeading1");
    expect(names).not.toContain("BulletList");
    expect(names).not.toContain("URL");
  });

  it("`インラインコード` の中の URL は装飾の対象にしない", () => {
    const names = nodeNames("a `https://example.com` b");
    expect(names).toContain("InlineCode");
    expect(names).not.toContain("URL");
  });

  it("表を表として読む", () => {
    expect(nodeNames("| a | b |\n| - | - |\n| 1 | 2 |")).toContain("Table");
  });
});

describe("urlHref", () => {
  it("http(s): / mailto: はそのまま", () => {
    expect(urlHref("https://example.com")).toBe("https://example.com");
    expect(urlHref("HTTP://example.com")).toBe("HTTP://example.com");
    expect(urlHref("mailto:a@example.com")).toBe("mailto:a@example.com");
  });

  it("スキーム無しの www. とメールアドレスは補う", () => {
    expect(urlHref("www.example.com")).toBe("http://www.example.com");
    expect(urlHref("a@example.com")).toBe("mailto:a@example.com");
  });

  it("[text](<url>) の <> は外し、相対の URL は開かない", () => {
    expect(urlHref("<https://example.com>")).toBe("https://example.com");
    expect(urlHref("/a")).toBeNull();
    expect(urlHref("a.html")).toBeNull();
  });

  it("それ以外のスキームは開かない", () => {
    expect(urlHref("javascript:alert(1)")).toBeNull();
    expect(urlHref("JavaScript:alert(1)")).toBeNull();
    expect(urlHref("data:text/html,x")).toBeNull();
    expect(urlHref("vbscript:x")).toBeNull();
  });
});
