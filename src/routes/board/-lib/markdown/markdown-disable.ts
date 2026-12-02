import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import type { PluggableList, Plugin } from "unified";

/**
 * Markdown の構文を名前で無効化する remark プラグイン (ブラックリスト)。
 * micromark (react-markdown のパーサー) の disable 拡張をそのまま使う。
 * 無効化した記法はパースされず、書いた文字がそのまま表示される。
 *
 * 構文名は micromark の construct の name (lib/constructs.js) / micromark-extension-gfm のもの。
 * 例: codeIndented, setextUnderline, htmlFlow, htmlText, thematicBreak, labelStartImage, table
 */
export const remarkDisable: Plugin<[readonly string[]]> = function (names) {
  // micromarkExtensions は remark-parse が unified の Data に足すフィールド (型はここでは見えないのでキャスト)
  const data = this.data() as { micromarkExtensions?: unknown[] };
  data.micromarkExtensions ??= [];
  data.micromarkExtensions.push({ disable: { null: [...names] } });
};

/**
 * 板で無効にする Markdown 記法。GFM (表・コード・太字・引用・リンク・チェックボックスなど) は使えるが、
 * 以下だけは無効にして、書いた文字がそのまま表示されるようにしている。
 * 編集中セクションの装飾 (src/routes/board/-lib/editor/section-markdown.ts の parser の remove) と対応させること:
 * 片方だけ変えると、編集中と表示で見た目が食い違う。
 * 使い方ページ (src/routes/(docs)/docs/guide.tsx) の「Markdown で書く」も合わせて直す
 */
export const BOARD_MARKDOWN_DISABLED: readonly string[] = [
  // HTML は有効にしない: 描画するには sanitize が要り、無効にすれば XSS の余地が構文ごと無くなる
  // (react-markdown は既定で HTML を捨てるが、書いた文字が消えるより文字のまま残す方が分かりやすい)
  "htmlFlow", // <div> などブロックの HTML
  "htmlText", // <span> などインラインの HTML
  // 画像は有効にしない: 外部の画像を勝手に読みに行き (読んだ人の IP が相手に渡る)、
  // スクショ (section-export.ts) も別オリジンの画像では描けない
  "labelStartImage", // ![alt](url)
  // 行頭スペース 4 つのコードブロックは有効にしない: 箇条書きをインデントしただけで発動する
  // (コードは ``` で書ける。見出し・箇条書きの判定 markdown-syntax.ts もこれが無効な前提)
  "codeIndented",
  // 次の行の === / --- で見出しにする記法は有効にしない: 文の下に --- の区切り線を引いたつもりが見出しになる
  // (見出しは # で書ける。見出しの折り返し幅の調整 markdown-heading-marks.ts も # の見出しだけを前提にしている)
  "setextUnderline",
  // 参照リンクの定義は有効にしない: [name]: url と書いた行が表示から消える ([text](url) で足りる)
  "definition",
  // 脚注は有効にしない: 脚注の id がセクションをまたいで重なり、脚注へのリンクも別タブで開いてしまう (BoardLink)
  "gfmFootnoteDefinition",
  "gfmFootnoteCall",
  "gfmPotentialFootnoteCall",
];

/**
 * 板の Markdown の remark プラグイン一式 (MarkdownView と、その描画を確かめるテストで同じものを使う)。
 * - 改行 1 つはそのまま改行として扱う (remark-breaks。メモなので)
 * - 打ち消し線は ~~ だけ: ~ 1 つでも打ち消すと、「9~18時、13~14時」のような範囲の書き方の間が消される
 *   (編集中の装飾 @lezer/markdown の Strikethrough も ~~ だけ)
 */
export const BOARD_REMARK_PLUGINS: PluggableList = [
  [remarkGfm, { singleTilde: false }],
  remarkBreaks,
  [remarkDisable, BOARD_MARKDOWN_DISABLED],
];
