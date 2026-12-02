import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vite-plus/test";

import { BOARD_REMARK_PLUGINS } from "./markdown-disable";
import { HEADING_RE, LIST_ITEM_RE } from "./markdown-syntax";

/** MarkdownView と同じ設定で 1 行を描画した HTML */
const render = (line: string) =>
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: BOARD_REMARK_PLUGINS }, line));

describe("見出しの判定は表示 (micromark) と一致する", () => {
  const lines = [
    "# a",
    "###### a",
    "####### a",
    "#",
    "## ",
    "#a",
    "#\ta",
    "   # a",
    "    # a",
    "\t# a",
    "\t\t## a",
    "  #a",
    "# a ##",
    "# #",
    "- # a",
  ];
  for (const line of lines) {
    it(JSON.stringify(line), () => {
      const h = /^<h([1-6])>(.*?)<\/h\1>$/.exec(render(line));
      const m = HEADING_RE.exec(line);
      expect(m ? m[1]!.length : null).toBe(h ? Number(h[1]) : null);
    });
  }
});

describe("LIST_ITEM_RE", () => {
  it("記号の後に空白がある行だけを項目にする", () => {
    for (const line of ["- a", "\t* a", "+ a", "1. a", "123456789) a", "- "])
      expect(LIST_ITEM_RE.test(line), line).toBe(true);
    for (const line of ["-a", "1.a", "1234567890. a", "a - b", "#"])
      expect(LIST_ITEM_RE.test(line), line).toBe(false);
  });
});

/** MarkdownView と同じ設定で複数行を描画した HTML (改行は比べやすいように除く) */
const renderBlock = (source: string) => render(source).replaceAll("\n", "");

describe("使える記法", () => {
  it("表は <table> として描画する", () => {
    expect(renderBlock("| a | b |\n| - | - |\n| 1 | 2 |")).toBe(
      "<table><thead><tr><th>a</th><th>b</th></tr></thead>" +
        "<tbody><tr><td>1</td><td>2</td></tr></tbody></table>",
    );
  });

  it("`インラインコード` は <code> にして、中の記号は装飾しない", () => {
    expect(renderBlock("a `**b** https://x.example` c")).toBe(
      "<p>a <code>**b** https://x.example</code> c</p>",
    );
  });

  it("``` のコードブロックは言語名付きの <pre><code> にして、中の見出しや箇条書きの記号はそのまま見せる", () => {
    expect(renderBlock("```ts\n# a\n- b\n```")).toBe(
      '<pre><code class="language-ts"># a- b</code></pre>',
    );
  });

  it("太字・斜体・打ち消し線・引用・水平線・リンク・チェックボックスを描画する", () => {
    const html = renderBlock(
      "**b** *i* ~~s~~ [t](https://example.com)\n\n> q\n\n---\n\n- [x] done",
    );
    expect(html).toContain("<strong>b</strong>");
    expect(html).toContain("<em>i</em>");
    expect(html).toContain("<del>s</del>");
    expect(html).toContain('<a href="https://example.com">t</a>');
    expect(html).toContain("<blockquote><p>q</p></blockquote>");
    expect(html).toContain("<hr/>");
    expect(html).toContain('<input type="checkbox" disabled="" checked=""/>');
  });
});

describe("無効にした記法 (書いた文字のまま表示する)", () => {
  it("HTML はタグにせず文字のまま見せる", () => {
    const html = renderBlock('<script>alert(1)</script>\n\na <img src=x onerror="alert(1)"> b');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("画像は読み込まず、! とリンクにする", () => {
    expect(renderBlock("![猫](https://example.com/cat.png)")).toBe(
      '<p>!<a href="https://example.com/cat.png">猫</a></p>',
    );
  });

  it("javascript: のリンクは href を空にする", () => {
    expect(renderBlock("[x](javascript:alert(1))")).toBe('<p><a href="">x</a></p>');
  });

  it("~ 1 つは打ち消し線にしない (「9~18時、13~14時」の間が消されないように)", () => {
    expect(renderBlock("9~18時、13~14時")).toBe("<p>9~18時、13~14時</p>");
  });

  it("[name]: url の参照リンクの定義は消さずに文字のまま見せる", () => {
    expect(renderBlock("[メモ]: https://example.com")).toContain("[メモ]: ");
  });

  it("行頭スペース 4 つはコードブロックにしない", () => {
    expect(renderBlock("    code")).toBe("<p>code</p>");
  });
});
