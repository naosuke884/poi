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

/**
 * 段落の途中でインデント 4 以上 (またはタブ) の行に見出し / 箇条書きが来たとき段落を閉じる。
 * @lezer/markdown の BlockContext.advance() は、行頭スペース 4 つのコードブロックがある前提で
 * `line.indent < baseIndent + 4` のときしか段落を割る判定 (endLeafBlock) をしない。この板はそのコードブロックを
 * 外している (下の remove) ので、そのままでは深いインデントの行が前の段落の続き (lazy continuation) になる。
 * 箇条書きを選んで Tab で字下げした形 (`\t- a\n\t- b`、list-indent.ts) まで 1 つの項目の文にまとまってしまう。
 * leaf parser の nextLine はインデントに関係なく毎行呼ばれるので、ここで段落を確定させて (行は消費しない)
 * 次の advance() にブロックとして読ませる。
 * 段落を割れる条件は CommonMark と同じ: ATX 見出し (HEADING_RE)、空でない箇条書き、1 で始まる空でない番号付きだけ
 */
function interruptsParagraph(line: Line): boolean {
  const text = line.text.slice(line.pos);
  return HEADING_RE.test(text) || /^[-+*]\s+\S/.test(text) || /^1[.)]\s+\S/.test(text);
}
/**
 * 開いている番号付きリストの兄弟項目 (番号は 1 でなくてよい)。
 * interruptsParagraph は「段落を新しいリストで中断する」規則 (1 始まりのみ) しか見ていないため、
 * `\t1. a\n\t2. b` (リストを選択して Tab した形) の 2 行目が前の項目の本文に飲み込まれてしまう。
 * 「最内の文脈が番号付きリストの項目」かつ「この行でその項目が継続しなかった (line.depth < cx.depth。
 * 継続していれば行は項目の本文の深いインデントで、新しいリスト = 1 始まり規則の対象)」なら兄弟と見なす。
 * line.depth は公開 API に無い (実装にはある) ので、無くなったら兄弟と見なさない (前の項目の文の続きになる)
 */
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
    return true; // 現在行は消費しない: 次の advance() で ATXHeading / BulletList / OrderedList として読まれる
  }
  finish(): boolean {
    return false; // 通常の段落の終わりは既定の処理に任せる
  }
}

/**
 * 板の Markdown のパーサー。表示 (pipeline.ts) と編集中の装飾 (src/routes/board/-lib/editor/section-markdown.ts) の
 * 両方がこれで読むので、編集中の装飾と表示は必ず同じ解析結果に基づく。
 * 使える記法を変えたときは、使い方ページ (src/routes/(docs)/docs/guide.tsx) の「Markdown で書く」も合わせて直す。
 *
 * GFM の表・打ち消し線・チェックボックス・裸の URL の自動リンクを足し、以下の記法を外す (書いた文字のまま見せる)。
 * 名前は @lezer/markdown の DefaultBlockParsers / DefaultInline のキー (存在しない名前は黙って無視されるので注意)。
 * - 打ち消し線は lezer の Strikethrough が ~~ だけを受け付ける: ~ 1 つでも打ち消すと、「9~18時、13~14時」のような
 *   範囲の書き方の間が消される
 * - インラインの HTML (HTMLTag) は外さない: `<url>` の Autolink ノードはこのインラインパーサーが作る。
 *   表示はこのノードを要素にせず文字のまま見せる (pipeline.ts)
 */
export const boardMarkdownParser = parser.configure([
  {
    remove: [
      // HTML のブロックは有効にしない: 描画するには sanitize が要り、無効にすれば XSS の余地が構文ごと無くなる
      // (HTML を表示から捨てる手もあるが、書いた文字が消えるより文字のまま残す方が分かりやすい)
      "HTMLBlock",
      // 画像は有効にしない: 外部の画像を勝手に読みに行き (読んだ人の IP が相手に渡る)、
      // スクショ (section-export.ts) も別オリジンの画像では描けない。外すと `!` の後ろは [text](url) のリンクになる
      "Image",
      // 行頭スペース 4 つのコードブロックは有効にしない: 箇条書きをインデントしただけで発動する
      // (コードは ``` で書ける。見出し・箇条書きの判定 markdown-syntax.ts もこれが無効な前提)
      "IndentedCode",
      // 次の行の === / --- で見出しにする記法は有効にしない: 文の下に --- の区切り線を引いたつもりが見出しになる
      // (見出しは # で書ける。見出しの折り返し幅の調整 markdown-heading-marks.ts も # の見出しだけを前提にしている)
      "SetextHeading",
      // 参照リンクの定義は有効にしない: [name]: url と書いた行が表示から消える ([text](url) で足りる)
      "LinkReference",
    ],
  },
  { parseBlock: [{ name: "DeepIndentBreak", leaf: () => new DeepIndentBreak() }] },
  Table,
  Strikethrough,
  TaskList,
  Autolink,
]);
