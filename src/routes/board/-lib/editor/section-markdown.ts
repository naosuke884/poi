import { defineLanguageFacet, Language, languageDataProp, syntaxTree } from "@codemirror/language";
import type { Extension, Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

import { boardMarkdownParser } from "../markdown/markdown-parser";

/**
 * 編集中セクション (CodeMirror) の Markdown 言語と装飾。
 * ソースはそのまま (記号を隠さない) で、見出し・箇条書きの記号・URL だけ見た目を MarkdownView に近づける
 * (iA Writer 風)。装飾は見た目を変えるだけで doc の文字は一切変えない (replace decoration は使わない)。
 *
 * UI のフレームワークに依存しないモジュールにしてあるのは、jsdom + node でパーサーと装飾を単体で動かして確かめるため
 * (SectionEditor は sectionMarkdown() しか使わないが、部品を個別に export しているのもそのため)。
 *
 * `@codemirror/lang-markdown` は使わない: `@codemirror/lang-html` 一式を引き込んでバンドルが大きくなる。
 * 代わりに lang-markdown の mkLang と同じことをする (`@lezer/markdown` の parser を `Language` で包む)。
 */

// 装飾に付けるクラス名 (SectionEditor.module.css が `:global(...)` で指定する)
export const MD_CLASS = {
  heading: (level: number) => `md-h${level}`,
  mark: "md-mark",
  url: "md-url",
  /** 箇条書きの記号 (`-` / `1.`)。深さの色 (listColor) と組み合わせる */
  listMark: "md-li-mark",
  /** 箇条書きの行頭のインデント (空白)。深さの色の薄い帯にする */
  listIndent: "md-li-indent",
  /** 箇条書きの深さの色 (1 始まり、LIST_COLORS 個で一巡) */
  listColor: (depth: number) => `md-li-c${((depth - 1) % LIST_COLORS) + 1}`,
} as const;
// 箇条書きの深さの色数 (SectionEditor.module.css の .md-li-c1 〜 と同じ数)
export const LIST_COLORS = 4;

// Language の言語データ facet (載せるものは無いが、Language は Document ノードに付いたものを探す)
const languageData = defineLanguageFacet();

/**
 * 解析は表示と同じ板のパーサー (markdown-parser.ts) に任せ、言語データを足すだけにする。
 * GFM の `Autolink` 拡張は裸 URL (https:// / www. / メールアドレス) 用で、`<url>` の Autolink と同じくノード名は `URL`
 */
export const sectionMarkdownParser = boardMarkdownParser.configure({
  props: [languageDataProp.add({ Document: languageData })],
});

/** `syntaxTree(state)` が使えるように Language facet として state に入れる */
export const sectionMarkdownLanguage = new Language(
  languageData,
  sectionMarkdownParser,
  [],
  "markdown",
);

// ATXHeading1..6 → 見出し行 (見出しは 1 行なので行全体に line decoration)
const headingLine = new Map(
  [1, 2, 3, 4, 5, 6].map((level) => [
    `ATXHeading${level}`,
    Decoration.line({ class: MD_CLASS.heading(level) }),
  ]),
);
// 見出しの `#` (薄くするだけで隠さない: カーソル移動で行の高さや幅がガタつかないように)
const markDecoration = Decoration.mark({ class: MD_CLASS.mark });
// URL (リンク色 + 下線。通常クリックはカーソル移動なので、開き方を title で示す)
const urlDecoration = Decoration.mark({
  class: MD_CLASS.url,
  attributes: { title: "Ctrl / Cmd + クリックで開く" },
});

// 箇条書き: レイアウト (インデント幅や記号の位置) は変えず、色でネストの深さを示す。
// 記号は深さの色、行頭のインデント (空白) は同じ色の薄い帯 (プロポーショナルフォントではスペース 2 つの
// 字下げが細くて見えにくいので、幅はそのままに色で見せる)。深さごとに Decoration をキャッシュする
const listMarkCache = new Map<number, Decoration>();
const listIndentCache = new Map<number, Decoration>();
function listDecoration(cache: Map<number, Decoration>, base: string, depth: number): Decoration {
  let deco = cache.get(depth);
  if (!deco) {
    deco = Decoration.mark({ class: `${base} ${MD_CLASS.listColor(depth)}` });
    cache.set(depth, deco);
  }
  return deco;
}

function buildDecorations(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const { doc } = view.state;
  const tree = syntaxTree(view.state);
  // 行番号 → その行を含む最も深い ListItem の深さ (親の範囲は子の行も含むので、後から来る子で上書きされる)
  const listLines = new Map<number, number>();
  for (const { from, to } of view.visibleRanges) {
    let depth = 0;
    tree.iterate({
      from,
      to,
      enter(node) {
        const heading = headingLine.get(node.name);
        if (heading) {
          ranges.push(heading.range(doc.lineAt(node.from).from));
        } else if (node.name === "HeaderMark") {
          ranges.push(markDecoration.range(node.from, node.to));
        } else if (node.name === "URL" && !isLinkTextUrl(node.node)) {
          ranges.push(urlDecoration.range(node.from, node.to));
        } else if (node.name === "ListItem") {
          depth++;
          const first = doc.lineAt(node.from).number;
          const last = doc.lineAt(node.to).number;
          for (let n = first; n <= last; n++)
            listLines.set(n, Math.max(listLines.get(n) ?? 0, depth));
          const mark = node.node.getChild("ListMark");
          if (mark)
            ranges.push(
              listDecoration(listMarkCache, MD_CLASS.listMark, depth).range(mark.from, mark.to),
            );
        }
      },
      leave(node) {
        if (node.name === "ListItem") depth--;
      },
    });
  }
  // 行頭のインデント (項目の 1 行目の記号の前も、続きの行も)。空白が無い行 (深さ 1 の項目など) には何も付けない
  for (const [n, depth] of listLines) {
    const line = doc.line(n);
    const indent = /^[ \t]+/.exec(line.text)?.[0].length ?? 0;
    if (indent > 0)
      ranges.push(
        listDecoration(listIndentCache, MD_CLASS.listIndent, depth).range(
          line.from,
          line.from + indent,
        ),
      );
  }
  // 行装飾と mark が混ざり、visibleRanges の順にも依存するので sort させる
  return Decoration.set(ranges, true);
}

/** 構文木から装飾を作る。木は非同期に育つので、木が変わったときも作り直す */
export const sectionMarkdownDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/**
 * URL ノードの文字列を開ける href にする。
 * GFM の Autolink は `www.example.com` やメールアドレスもスキーム無しで URL にするので補う
 * (表示 markdown-tree.ts と同じ: www. は http://、メールアドレスは mailto:)。
 * [text](<url>) の `<>` は外す。スキーム付きは http(s): / mailto: だけ開く (javascript: などは null。
 * 表示 (markdown-tree.ts) も href を空にする)。[text](/path) のような相対の URL も、開く先が無いので null
 */
export function urlHref(written: string): string | null {
  const text = written.replace(/^<(.*)>$/, "$1");
  if (/^[a-z][-\w+.]*:/i.test(text)) return /^(https?|mailto):/i.test(text) ? text : null;
  if (/^www\./i.test(text)) return `http://${text}`;
  if (/^[^\s/@]+@[^\s/@]+$/.test(text)) return `mailto:${text}`;
  return null;
}

/**
 * リンクの文字 (`[ここ](url)`) に書かれた裸の URL か。
 * GFM の Autolink はリンクの文字の中にも URL ノードを作るが、表示ではその文字はリンク先への
 * リンクであって、文字の中の URL 自体はリンクにならない。リンク先の URL も同じ Link の子なので、
 * 「親が Link の URL」では区別できない。直接の子の LinkMark は `[` `]` `(` `)` の順で、2 つ目が
 * 文字の終わり、3 つ目 (`(`) があるときだけインラインリンク。`(` は閉じ `)` が揃ってから付くので、
 * 書きかけの `[url](https://…` では文字の中の URL を開けるままにする。
 * `<url>` の `<` `>` も LinkMark だが Autolink の中なので、ここの数には入らない。`<url>` は表示でも
 * リンクの文字の中でリンクになるので、対象にしない。定義の無い `[url]` は Link になるが `(` が無く、
 * 表示は中の URL をリンクにするので、同じく対象にしない。
 */
function isLinkTextUrl(url: SyntaxNode): boolean {
  if (url.parent?.name === "Autolink") return false;
  for (let parent = url.parent; parent; parent = parent.parent) {
    if (parent.name !== "Link") continue;
    let marks = 0;
    let labelEnd = -1;
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.name !== "LinkMark") continue;
      marks++;
      if (marks === 2) labelEnd = child.from;
      else if (marks === 3) return url.from < labelEnd;
    }
    return false;
  }
  return false;
}

/** pos を含む URL ノードの文字列 (無ければ null)。リンクの文字の中の裸 URL は含めない */
function urlAt(view: EditorView, pos: number): string | null {
  const tree = syntaxTree(view.state);
  for (
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1);
    node;
    node = node.parent
  ) {
    if (node.name === "URL" && !isLinkTextUrl(node)) return view.state.sliceDoc(node.from, node.to);
  }
  return null;
}

/**
 * Ctrl / Cmd + クリックで URL を新しいタブで開く。通常クリックは編集中なのでカーソル移動のまま。
 * mousedown で処理して true を返し、CodeMirror が Ctrl+クリックを複数カーソルの追加として扱わないようにする
 */
export const sectionMarkdownLinkOpener = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
    const target =
      event.target instanceof Element ? event.target.closest(`.${MD_CLASS.url}`) : null;
    if (!target) return false;
    // mark 装飾は他の装飾と重なると複数の span に分かれるので、クリックした span の位置から構文木で URL 全体を得る
    const url = urlAt(view, view.posAtDOM(target));
    if (url === null) return false;
    event.preventDefault();
    const href = urlHref(url);
    if (href !== null) window.open(href, "_blank", "noopener");
    return true;
  },
});

/** 編集中セクションの Markdown 一式 (言語 + 装飾 + リンクを開く) */
export function sectionMarkdown(): Extension {
  return [sectionMarkdownLanguage, sectionMarkdownDecorations, sectionMarkdownLinkOpener];
}
