import { describe, expect, it } from "vite-plus/test";

import { markdownHtml } from "./markdown-test";
import type { MdElement, MdNode } from "./markdown-tree";
import { boardMarkdownTree } from "./pipeline";

/** source の 1 つ目のリンク */
function linkOf(source: string): MdElement {
  const find = (nodes: MdNode[]): MdElement | undefined => {
    for (const node of nodes) {
      if (node.type !== "element") continue;
      if (node.tag === "a") return node;
      const found = find(node.children);
      if (found) return found;
    }
    return undefined;
  };
  const link = find(boardMarkdownTree(source).children);
  if (!link) throw new Error(`link not found: ${source}`);
  return link;
}
const hrefOf = (source: string) => linkOf(source).attrs.href;

/** 木に処理を通さずに描画した HTML */
const render = (source: string) => markdownHtml(source);

describe("リンク先の安全のための既定", () => {
  it("javascript: などのリンク先は空にする", () => {
    expect(hrefOf("[a](javascript:alert(1))")).toBe("");
    expect(hrefOf("[a](JavaScript:alert(1))")).toBe("");
    expect(hrefOf("[a](data:text/html,x)")).toBe("");
    expect(hrefOf("[a](vbscript:x)")).toBe("");
    expect(hrefOf("<javascript:alert(1)>")).toBe("");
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

  it("URL に使えない文字は %XX にし、すでに %XX のところはそのまま", () => {
    expect(hrefOf("[a](https://ja.wikipedia.org/wiki/東京)")).toBe(
      "https://ja.wikipedia.org/wiki/%E6%9D%B1%E4%BA%AC",
    );
    expect(hrefOf("[a](<https://example.com/a b>)")).toBe("https://example.com/a%20b");
    expect(hrefOf("https://example.com/%E6%9D%B1")).toBe("https://example.com/%E6%9D%B1");
  });
});

describe("Markdown の書き方と表示", () => {
  it("改行 1 つは改行として見せ、続きの行の行頭の空白と引用の > は見せない", () => {
    expect(render("1 行目\n2 行目")).toBe("<p>1 行目<br/>2 行目</p>");
    expect(render("- a\n  b")).toBe("<ul><li>a<br/>b</li></ul>");
    expect(render("> a\n> b")).toBe("<blockquote><p>a<br/>b</p></blockquote>");
    expect(render("a  \nb")).toBe("<p>a<br/>b</p>");
  });

  it("エスケープと文字参照は、表す文字にする", () => {
    expect(render("\\*a\\* &amp; &#x41; &copy; &nosuch;")).toBe(
      "<p>*a* &amp; A © &amp;nosuch;</p>",
    );
    expect(linkOf("[a](https://example.com/?a=1&amp;b=\\_)").attrs.href).toBe(
      "https://example.com/?a=1&b=_",
    );
  });

  it("裸の URL は、www. には http:// を、メールアドレスには mailto: を足してリンクにする", () => {
    expect(hrefOf("見る www.example.com を")).toBe("http://www.example.com");
    expect(hrefOf("a@example.com")).toBe("mailto:a@example.com");
    expect(hrefOf("<a@example.com>")).toBe("mailto:a@example.com");
  });

  it("リンクの文字の中の URL はリンクにせず、文字のまま見せる", () => {
    expect(render("[https://a.example](https://b.example)")).toBe(
      '<p><a href="https://b.example">https://a.example</a></p>',
    );
    expect(render('[**a**](https://b.example "題")')).toBe(
      '<p><a href="https://b.example" title="題"><strong>a</strong></a></p>',
    );
  });

  it("定義の無い参照リンクは文字のまま見せる", () => {
    expect(render("[a] と [b][c]")).toBe("<p>[a] と [b][c]</p>");
  });

  it("項目の間に空行が無い箇条書きは項目の文を段落にせず、空行があれば段落にする", () => {
    expect(render("- a\n- b")).toBe("<ul><li>a</li><li>b</li></ul>");
    expect(render("- a\n\n- b")).toBe("<ul><li><p>a</p></li><li><p>b</p></li></ul>");
    expect(render("- a\n\n  b\n- c")).toBe("<ul><li><p>a</p><p>b</p></li><li><p>c</p></li></ul>");
    // 入れ子の箇条書きの中の空行は、外の箇条書きを段落にしない
    expect(render("- a\n  - b\n\n  - c")).toBe(
      "<ul><li>a<ul><li><p>b</p></li><li><p>c</p></li></ul></li></ul>",
    );
  });

  it("箇条書きを Tab で字下げした形 (行頭がタブ) も、行ごとの項目にする", () => {
    // 項目ごとに別のリストになるが、余白は空行の数だけで番号も続くので、見た目は 1 つの箇条書きと同じ
    expect(render("\t- a\n\t- b")).toBe("<ul><li>a</li></ul><ul><li>b</li></ul>");
    expect(render("\t1. a\n\t2. b")).toBe('<ol><li>a</li></ol><ol start="2"><li>b</li></ol>');
    expect(render("a\n\t- b\n\t# c")).toBe("<p>a</p><ul><li>b</li></ul><h1>c</h1>");
  });

  it("番号付きの箇条書きは書いた番号から始める", () => {
    expect(render("3. a\n4. b")).toBe('<ol start="3"><li>a</li><li>b</li></ol>');
    expect(render("1. a")).toBe("<ol><li>a</li></ol>");
  });

  it("チェックボックスの項目は、押せない input と項目の文にする", () => {
    expect(render("- [ ] a\n- [x] b")).toBe(
      '<ul class="contains-task-list">' +
        '<li class="task-list-item"><input type="checkbox" disabled/> a</li>' +
        '<li class="task-list-item"><input type="checkbox" checked disabled/> b</li></ul>',
    );
    expect(render("- [ ] a\n\n- [X] b")).toBe(
      '<ul class="contains-task-list">' +
        '<li class="task-list-item"><p><input type="checkbox" disabled/> a</p></li>' +
        '<li class="task-list-item"><p><input type="checkbox" checked disabled/> b</p></li></ul>',
    );
  });

  it("表の列の揃えを align にし、足りないセルは空で足し、多いセルは捨てる", () => {
    expect(render("| a | b | c |\n| :- | :-: | -: |\n| 1 |\n| 1 | 2 | 3 | 4 |")).toBe(
      '<table><thead><tr><th align="left">a</th><th align="center">b</th><th align="right">c</th></tr></thead>' +
        '<tbody><tr><td align="left">1</td><td align="center"></td><td align="right"></td></tr>' +
        '<tr><td align="left">1</td><td align="center">2</td><td align="right">3</td></tr></tbody></table>',
    );
    expect(render("| a | | c |\n| - | - | - |\n| \\| | | 3 |")).toBe(
      "<table><thead><tr><th>a</th><th></th><th>c</th></tr></thead>" +
        "<tbody><tr><td>|</td><td></td><td>3</td></tr></tbody></table>",
    );
  });

  it("コードブロックは引用の > や箇条書きのインデントを除いた中身にする", () => {
    expect(render("> ```\n> a\n>\n>  b\n> ```")).toBe(
      "<blockquote><pre><code>a\n\n b\n</code></pre></blockquote>",
    );
    expect(render("- ```js\n  a\n  ```")).toBe(
      '<ul><li><pre><code class="language-js">a\n</code></pre></li></ul>',
    );
    expect(render("```\n```")).toBe("<pre><code></code></pre>");
    // 空の行も 1 行ずつ (エディタと同じ行の数にする)
    expect(render("```\n\n```")).toBe("<pre><code>\n</code></pre>");
    expect(render("```\n\n\n```")).toBe("<pre><code>\n\n</code></pre>");
    expect(render("```\na\n\n```")).toBe("<pre><code>a\n\n</code></pre>");
  });

  it("`インラインコード` の前後の空白 1 つは除き、改行は空白にする", () => {
    expect(render("`` `a` `` `b\nc`")).toBe("<p><code>`a`</code> <code>b c</code></p>");
  });
});
