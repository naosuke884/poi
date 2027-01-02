import {
  Autolink,
  type BlockContext,
  type LeafBlock,
  type LeafBlockParser,
  type Line,
  parser,
  Strikethrough,
  Table,
  TaskList,
} from "@lezer/markdown";

import { HEADING_RE } from "./markdown-syntax";

function interruptsParagraph(line: Line): boolean {
  const text = line.text.slice(line.pos);
  return HEADING_RE.test(text) || /^[-+*]\s+\S/.test(text) || /^1[.)]\s+\S/.test(text);
}
// interruptsParagraph だけで判定しないのは、1 始まりの番号しか見ないので、`\t1. a\n\t2. b` (リストを選択して Tab した形) の
// 2 行目が前の項目の本文に飲み込まれるため。
// 項目が続いている行 (line.depth >= cx.depth) を兄弟と見なさないのは、その行は項目の本文の深いインデントで、
// 新しいリストとして 1 始まりの規則に従うため
function continuesOrderedList(cx: BlockContext, line: Line): boolean {
  const lineDepth = (line as { depth?: number }).depth;
  return (
    typeof lineDepth === "number" &&
    lineDepth < cx.depth &&
    cx.depth >= 2 &&
    cx.parentType(cx.depth - 1).name === "ListItem" &&
    cx.parentType(cx.depth - 2).name === "OrderedList" &&
    /^\d{1,9}[.)][ \t]+\S/.test(line.text.slice(line.pos))
  );
}
// 段落の割り方を @lezer/markdown の既定に任せないのは、行頭スペース 4 つのコードブロックがある前提で
// `line.indent < baseIndent + 4` のときしか段落を割らず、そのコードブロックを外したこの板では、深いインデントの行
// (箇条書きを Tab で字下げした `\t- a\n\t- b`) が前の段落の続きになるため
class DeepIndentBreak implements LeafBlockParser {
  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (line.indent < line.baseIndent + 4) return false;
    if (!interruptsParagraph(line) && !continuesOrderedList(cx, line)) return false;
    cx.addLeafElement(
      leaf,
      cx.elt(
        "Paragraph",
        leaf.start,
        leaf.start + leaf.content.length,
        cx.parser.parseInline(leaf.content, leaf.start),
      ),
    );
    return true;
  }
  finish(): boolean {
    return false;
  }
}

// 使える記法を変えたときは、使い方ページ (src/routes/(docs)/docs/guide.tsx) の「Markdown で書く」も合わせて直す
export const boardMarkdownParser = parser.configure([
  {
    // インラインの HTML (HTMLTag) を外さないのは、`<url>` の Autolink ノードをこのインラインパーサーが作るため
    remove: [
      // HTML のブロックを有効にしないのは、描画するには sanitize が要り、無効にすれば XSS の余地が構文ごと無くなるため
      // (HTML を表示から捨てないのは、書いた文字が消えるより文字のまま残す方が分かりやすいため)
      "HTMLBlock",
      // 画像を有効にしないのは、外部の画像を勝手に読みに行く (読んだ人の IP が相手に渡る) ため
      "Image",
      // 行頭スペース 4 つのコードブロックを有効にしないのは、箇条書きをインデントしただけで発動するため (コードは ``` で書ける)
      "IndentedCode",
      // 次の行の === / --- で見出しにする記法を有効にしないのは、文の下に --- の区切り線を引いたつもりが見出しになるため
      // (見出しは # で書ける)
      "SetextHeading",
      // 参照リンクの定義を有効にしないのは、[name]: url と書いた行が表示から消えるため ([text](url) で足りる)
      "LinkReference",
    ],
  },
  { parseBlock: [{ name: "DeepIndentBreak", leaf: () => new DeepIndentBreak() }] },
  Table,
  // ~ 1 つの打ち消し線を足さないのは、「9~18時、13~14時」のような範囲の書き方の間が消されるため
  Strikethrough,
  TaskList,
  Autolink,
]);
