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

// SectionEditor の中に書かず UI のフレームワークに依存しないモジュールにしてあるのは、jsdom + node でパーサーと
// 装飾を単体で動かして確かめるため (SectionEditor は sectionMarkdown() しか使わないが、部品を個別に export
// しているのもそのため)。
// `@codemirror/lang-markdown` を使わないのは、`@codemirror/lang-html` 一式を引き込んでバンドルが大きくなるため

export const MD_CLASS = {
  heading: (level: number) => `md-h${level}`,
  mark: "md-mark",
  url: "md-url",
  listMark: "md-li-mark",
  listIndent: "md-li-indent",
  listColor: (depth: number) => `md-li-c${((depth - 1) % LIST_COLORS) + 1}`,
} as const;
export const LIST_COLORS = 4;

// 載せるものが無くても言語データの facet を省かないのは、Language が Document ノードに付いたものを探すため
const languageData = defineLanguageFacet();

export const sectionMarkdownParser = boardMarkdownParser.configure({
  props: [languageDataProp.add({ Document: languageData })],
});

export const sectionMarkdownLanguage = new Language(
  languageData,
  sectionMarkdownParser,
  [],
  "markdown",
);

const headingLine = new Map(
  [1, 2, 3, 4, 5, 6].map((level) => [
    `ATXHeading${level}`,
    Decoration.line({ class: MD_CLASS.heading(level) }),
  ]),
);
// 見出しの `#` を隠さないのは、カーソル移動で行の高さや幅がガタつかないようにするため
const markDecoration = Decoration.mark({ class: MD_CLASS.mark });
const urlDecoration = Decoration.mark({
  class: MD_CLASS.url,
  attributes: { title: "Ctrl / Cmd + クリックで開く" },
});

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
  // sort を省かないのは、行装飾と mark が混ざり、visibleRanges の順にも依存するため
  return Decoration.set(ranges, true);
}

// doc と viewport の変化だけで作り直さないのは、構文木が非同期に育つため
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

export function urlHref(written: string): string | null {
  const text = written.replace(/^<(.*)>$/, "$1");
  if (/^[a-z][-\w+.]*:/i.test(text)) return /^(https?|mailto):/i.test(text) ? text : null;
  if (/^www\./i.test(text)) return `http://${text}`;
  if (/^[^\s/@]+@[^\s/@]+$/.test(text)) return `mailto:${text}`;
  return null;
}

// 「親が Link の URL」で判定しないのは、リンク先の URL も同じ Link の子で区別できないため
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

// click で処理しないのは、先に mousedown で true を返さないと、CodeMirror が Ctrl+クリックを
// 複数カーソルの追加として扱うため
export const sectionMarkdownLinkOpener = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
    const target =
      event.target instanceof Element ? event.target.closest(`.${MD_CLASS.url}`) : null;
    if (!target) return false;
    // クリックした span の文字を URL としないのは、mark 装飾は他の装飾と重なると複数の span に分かれるため
    const url = urlAt(view, view.posAtDOM(target));
    if (url === null) return false;
    event.preventDefault();
    const href = urlHref(url);
    if (href !== null) window.open(href, "_blank", "noopener");
    return true;
  },
});

export function sectionMarkdown(): Extension {
  return [sectionMarkdownLanguage, sectionMarkdownDecorations, sectionMarkdownLinkOpener];
}
