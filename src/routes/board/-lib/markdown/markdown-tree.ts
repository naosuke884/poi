import type { SyntaxNode } from "@lezer/common";
import { decodeNamedCharacterReference } from "decode-named-character-reference";

import { boardMarkdownParser } from "./markdown-parser";

/** 表示の要素の木 (MarkdownView が Solid の要素にする)。属性は HTML の名前のまま持つ */
export type MdText = { type: "text"; value: string };
export type MdElement = {
  type: "element";
  tag: string;
  attrs: Record<string, string | number | boolean>;
  children: MdNode[];
  /** 元テキストの範囲。描くときに足した要素 (チェックボックス、足りない表のセルなど) には無い */
  from?: number;
  to?: number;
};
export type MdNode = MdText | MdElement;
export type MdRoot = { type: "root"; children: MdElement[]; from: number; to: number };

/**
 * Markdown を、表示の要素の木にする。解析は編集中の装飾と同じ boardMarkdownParser。
 * 構文木の形はほぼ HTML の形だが、次のことは構文木に無いのでここで決める (CommonMark / GFM の HTML と同じにする):
 * - 改行 1 つも <br> にする (メモなので、書いた改行をそのまま見せる)。続きの行の行頭の空白と引用の `>` は除く
 * - 箇条書きの項目の間か、項目の中のブロックの間に空行があれば、項目の文を <p> で包む (無ければ包まない)
 * - エスケープ (`\*`) と文字参照 (`&amp;`) は、表す文字にする
 * - 裸の URL の href は、`www.` には `http://`、メールアドレスには `mailto:` を足す
 * - インラインの HTML (`<b>` など) と、定義の無い参照リンク (`[a]`) は文字のまま見せる
 * - http(s)・mailto など以外のプロトコルの URL (javascript: など) は空にする
 */
export function markdownTree(source: string): MdRoot {
  const top = boardMarkdownParser.parse(source).topNode;
  return { type: "root", children: blocks(top, source), from: 0, to: source.length };
}

const element = (
  tag: string,
  node: { from: number; to: number } | null,
  attrs: MdElement["attrs"],
  children: MdNode[],
): MdElement => ({
  type: "element",
  tag,
  attrs,
  children,
  ...(node ? { from: node.from, to: node.to } : {}),
});

const text = (value: string): MdText => ({ type: "text", value });

function* childNodes(node: SyntaxNode): Generator<SyntaxNode> {
  for (let c = node.firstChild; c; c = c.nextSibling) yield c;
}

function blocks(parent: SyntaxNode, src: string): MdElement[] {
  const out: MdElement[] = [];
  for (const node of childNodes(parent)) {
    const b = block(node, src);
    if (b) out.push(b);
  }
  return out;
}

function block(node: SyntaxNode, src: string): MdElement | null {
  const heading = /^ATXHeading([1-6])$/.exec(node.name);
  if (heading) return element(`h${heading[1]}`, node, {}, inline(node, src));
  switch (node.name) {
    case "QuoteMark":
    case "ListMark":
      return null;
    case "BulletList":
    case "OrderedList":
      return list(node, src);
    case "Blockquote":
      return element("blockquote", node, {}, blocks(node, src));
    case "FencedCode":
      return code(node, src);
    case "HorizontalRule":
      return element("hr", node, {}, []);
    case "Table":
      return table(node, src);
    default:
      // Paragraph と、項目の外に出てきた Task など
      return element("p", node, {}, inline(node, src));
  }
}

/** a と b の間 (ブロックの間) に空行があるか。引用の中の空行は `>` だけの行 */
const blankBetween = (src: string, a: number, b: number) => /\n[ \t>]*\n/.test(src.slice(a, b));

function list(node: SyntaxNode, src: string): MdElement {
  const items = [...childNodes(node)].filter((c) => c.name === "ListItem");
  const loose = items.some((item, i) => {
    const prev = items[i - 1];
    if (prev && blankBetween(src, prev.to, item.from)) return true;
    const parts = [...childNodes(item)].filter((c) => c.name !== "ListMark");
    return parts.some((part, k) => k > 0 && blankBetween(src, parts[k - 1]!.to, part.from));
  });
  const children = items.map((item) => listItem(item, src, loose));
  const attrs: MdElement["attrs"] = {};
  if (node.name === "OrderedList") {
    const mark = items[0]?.getChild("ListMark");
    const start = mark ? Number.parseInt(src.slice(mark.from, mark.to), 10) : 1;
    if (start !== 1) attrs.start = start;
  }
  if (items.some((item) => item.getChild("Task"))) attrs.class = "contains-task-list";
  return element(node.name === "OrderedList" ? "ol" : "ul", node, attrs, children);
}

function listItem(item: SyntaxNode, src: string, loose: boolean): MdElement {
  const children: MdNode[] = [];
  let task = false;
  for (const part of childNodes(item)) {
    let b: MdElement | null;
    if (part.name === "Task") {
      task = true;
      const marker = part.getChild("TaskMarker");
      const checked = marker ? /x/i.test(src.slice(marker.from, marker.to)) : false;
      const content = inline(part, src);
      b = element("p", part, {}, [
        element("input", null, { type: "checkbox", checked, disabled: true }, []),
        ...(content.length > 0 ? [text(" ")] : []),
        ...content,
      ]);
    } else {
      b = block(part, src);
    }
    if (!b) continue;
    if (!loose && b.tag === "p") children.push(...b.children);
    else children.push(b);
  }
  return element("li", item, task ? { class: "task-list-item" } : {}, children);
}

function code(node: SyntaxNode, src: string): MdElement {
  const info = node.getChild("CodeInfo");
  const lang = info ? unescape(src.slice(info.from, info.to)).split(/\s/)[0] : "";
  // 中身は CodeText をつなげたもの (引用の `>` や箇条書きのインデントは CodeText の外にある)
  let value = node
    .getChildren("CodeText")
    .map((c) => src.slice(c.from, c.to))
    .join("");
  const marks = node.getChildren("CodeMark");
  const close = marks.length > 1 ? marks.at(-1)! : null;
  if (close) {
    // 各行の後ろに改行を付けた形にする。CodeText は最後の行の改行を含まず、空の行だけのときは含むので、
    // 足す数は開きと閉じの間の行の数から決める
    const lines = newlines(src.slice(node.from, close.from)) - 1;
    value += "\n".repeat(Math.max(0, lines - newlines(value)));
  } else if (value) {
    value += "\n";
  }
  return element("pre", node, {}, [
    element("code", node, lang ? { class: `language-${lang}` } : {}, value ? [text(value)] : []),
  ]);
}

const newlines = (s: string) => s.split("\n").length - 1;

type Align = "left" | "right" | "center" | null;

function table(node: SyntaxNode, src: string): MdElement {
  const delimiter = node.getChild("TableDelimiter");
  const aligns: Align[] = delimiter
    ? src
        .slice(delimiter.from, delimiter.to)
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => {
          const c = cell.trim();
          const left = c.startsWith(":");
          const right = c.endsWith(":");
          return left && right ? "center" : left ? "left" : right ? "right" : null;
        })
    : [];
  const header = node.getChild("TableHeader");
  const rows = node.getChildren("TableRow");
  // 列の数は区切りの行に合わせる (足りないセルは空で足し、多いセルは捨てる)
  const row = (r: SyntaxNode, tag: "th" | "td") => {
    const cells = tableCells(r, src);
    return element(
      "tr",
      r,
      {},
      aligns.map((align, i) => {
        const cell = cells[i] ?? null;
        return element(tag, cell, align ? { align } : {}, cell ? inline(cell, src) : []);
      }),
    );
  };
  const children: MdElement[] = [];
  if (header) children.push(element("thead", header, {}, [row(header, "th")]));
  const first = rows[0];
  const last = rows.at(-1);
  if (first && last) {
    children.push(
      element(
        "tbody",
        { from: first.from, to: last.to },
        {},
        rows.map((r) => row(r, "td")),
      ),
    );
  }
  return element("table", node, {}, children);
}

/**
 * 表の行のセル (区切りの `|` の間ごと。空のセルは null)。lezer は空のセルにノードを作らないので、
 * 区切りの位置から数える
 */
function tableCells(r: SyntaxNode, src: string): (SyntaxNode | null)[] {
  const cells: (SyntaxNode | null)[] = [];
  let current: SyntaxNode | null = null;
  let started = false;
  let pos = r.from;
  for (const c of childNodes(r)) {
    if (c.name === "TableDelimiter") {
      if (current || started || src.slice(pos, c.from).trim() !== "") cells.push(current);
      current = null;
      started = true;
      pos = c.to;
    } else if (c.name === "TableCell") {
      current = c;
    }
  }
  if (current || src.slice(pos, r.to).trim() !== "") cells.push(current);
  return cells;
}

/** インラインの解析の途中の状態 */
type InlineState = { src: string; out: MdNode[]; atLineStart: boolean; inLink: boolean };

/**
 * ブロック node の from から to までのインラインの内容。見出しやチェックボックスの記号など、内容でないノードは飛ばす。
 * 先頭と末尾の空白は除く
 */
function inline(node: SyntaxNode, src: string, from = node.from, to = node.to): MdNode[] {
  const st: InlineState = { src, out: [], atLineStart: true, inLink: false };
  inlineRange(node, from, to, st);
  trimEnd(st.out);
  return st.out;
}

const SKIPPED = new Set([
  "QuoteMark",
  "TaskMarker",
  "HeaderMark",
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "LinkMark",
]);
const WRAPPERS: Record<string, string> = {
  Emphasis: "em",
  StrongEmphasis: "strong",
  Strikethrough: "del",
};

function inlineRange(parent: SyntaxNode, from: number, to: number, st: InlineState) {
  const { src } = st;
  let pos = from;
  for (const c of childNodes(parent)) {
    if (c.to <= from || c.from >= to) continue;
    gap(src.slice(pos, c.from), st);
    pos = c.to;
    if (SKIPPED.has(c.name)) continue;
    const wrapper = WRAPPERS[c.name];
    if (wrapper) {
      st.out.push(withOut(st, element(wrapper, c, {}, []), () => inlineRange(c, c.from, c.to, st)));
    } else if (c.name === "InlineCode") {
      st.out.push(element("code", c, {}, [text(inlineCode(c, src))]));
    } else if (c.name === "Link") {
      link(c, st);
    } else if (c.name === "Autolink" || c.name === "URL") {
      const url = c.name === "URL" ? c : c.getChild("URL");
      const written = url ? src.slice(url.from, url.to) : "";
      // リンクの文字の中の裸の URL は文字のまま。<url> はリンクの文字の中でもリンクにする (書いた人がリンクにすると決めた形)
      if (!url || (st.inLink && c.name === "URL")) gap(src.slice(c.from, c.to), st);
      else st.out.push(element("a", c, { href: safeUrl(autolinkHref(written)) }, [text(written)]));
    } else if (c.name === "Escape") {
      st.out.push(text(src.slice(c.from + 1, c.to)));
    } else if (c.name === "Entity") {
      st.out.push(text(decodeEntity(src.slice(c.from, c.to))));
    } else if (c.name === "HardBreak") {
      trimEnd(st.out);
      st.out.push(element("br", c, {}, []));
      st.atLineStart = true;
      continue;
    } else {
      // インラインの HTML (HTMLTag・Comment など) は文字のまま
      gap(src.slice(c.from, c.to), st);
      continue;
    }
    st.atLineStart = false;
  }
  gap(src.slice(pos, to), st);
}

/** el の子を作る間だけ、出力先を el の子にする */
function withOut(st: InlineState, el: MdElement, fill: () => void): MdElement {
  const out = st.out;
  st.out = el.children;
  fill();
  st.out = out;
  return el;
}

/** ノードの間の文字。改行は <br> にし、行末の空白と次の行の行頭の空白は除く */
function gap(value: string, st: InlineState) {
  const lines = value.split("\n");
  lines.forEach((line, i) => {
    if (i > 0) {
      trimEnd(st.out);
      st.out.push(element("br", null, {}, []));
      st.atLineStart = true;
    }
    const s = st.atLineStart ? line.replace(/^[ \t]+/, "") : line;
    if (!s) return;
    st.out.push(text(s));
    st.atLineStart = false;
  });
}

/** 末尾のテキストの行末の空白を除く (空になったら消す) */
function trimEnd(out: MdNode[]) {
  const last = out.at(-1);
  if (last?.type !== "text") return;
  last.value = last.value.replace(/[ \t\r]+$/, "");
  if (!last.value) out.pop();
}

function inlineCode(c: SyntaxNode, src: string): string {
  const marks = c.getChildren("CodeMark");
  const start = marks[0]?.to ?? c.from;
  const end = marks.length > 1 ? marks.at(-1)!.from : c.to;
  // 引用の中で折り返したコードは、続きの行の `>` を除く
  let value = "";
  let pos = start;
  for (const q of c.getChildren("QuoteMark")) {
    value += src.slice(pos, q.from);
    pos = q.to;
  }
  value += src.slice(pos, end);
  value = value.replace(/\r?\n[ \t]*/g, " ");
  // 前後の空白 1 つは、中身が ` で始まる・終わるときのためのもの
  return /^ .*[^ ].* $/s.test(value) ? value.slice(1, -1) : value;
}

function link(c: SyntaxNode, st: InlineState) {
  const { src } = st;
  const marks = c.getChildren("LinkMark");
  const open = marks[0];
  const close = marks[1];
  const paren = marks[2];
  if (!open || !close || !paren || src.slice(paren.from, paren.to) !== "(") {
    // 定義の無い参照リンク ([a] / [a][b]) は文字のまま (中の強調などは描く)
    gap(src.slice(c.from, open?.to ?? c.from), st);
    inlineRange(c, open?.to ?? c.from, close?.from ?? c.to, st);
    gap(src.slice(close?.from ?? c.to, c.to), st);
    return;
  }
  // リンクの文字の中の裸の URL も URL ノードなので、( より後ろのものを選ぶ
  const url = c.getChildren("URL").find((u) => u.from >= paren.to);
  const title = c.getChild("LinkTitle");
  const attrs: MdElement["attrs"] = {
    href: url ? safeUrl(unescape(src.slice(url.from, url.to).replace(/^<(.*)>$/s, "$1"))) : "",
  };
  if (title) attrs.title = unescape(src.slice(title.from + 1, title.to - 1));
  const inLink = st.inLink;
  st.inLink = true;
  st.out.push(
    withOut(st, element("a", c, attrs, []), () => inlineRange(c, open.to, close.from, st)),
  );
  st.inLink = inLink;
}

/** 自動リンクの href: スキームの無い `www.` には `http://`、メールアドレスには `mailto:` を足す */
function autolinkHref(written: string): string {
  if (/^[a-z][-\w+.]*:/i.test(written)) return written;
  if (/^www\./i.test(written)) return `http://${written}`;
  if (written.includes("@")) return `mailto:${written}`;
  return written;
}

/** リンク先・題名・言語名のエスケープと文字参照を、表す文字にする */
function unescape(value: string): string {
  return value.replace(
    /\\([!-/:-@[-`{-~])|&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][\da-z]*);/gi,
    (m, esc) => (esc === undefined ? decodeEntity(m) : (esc as string)),
  );
}

/** 文字参照 (`&amp;` / `&#123;` / `&#x7b;`) が表す文字。名前の分からない参照はそのまま */
function decodeEntity(ref: string): string {
  const body = ref.slice(1, -1);
  if (body[0] !== "#") return decodeNamedCharacterReference(body) || ref;
  const hex = body[1] === "x" || body[1] === "X";
  const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return String.fromCodePoint(valid ? code : 0xfffd);
}

// 書いてよいプロトコル。これ以外 (javascript: など) の URL は空にする (React 版で使っていた react-markdown 10 の既定と同じ)
const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i;

/**
 * リンク先の URL。プロトコルが安全なもの (または相対) でなければ空にする。
 * URL に使えない文字 (日本語・空白など) は %XX にする (すでに %XX のところはそのまま)
 */
function safeUrl(value: string): string {
  const colon = value.indexOf(":");
  const questionMark = value.indexOf("?");
  const numberSign = value.indexOf("#");
  const slash = value.indexOf("/");
  if (
    // プロトコルが無ければ相対
    colon === -1 ||
    // 最初の : が ? # / より後なら、それはプロトコルではない
    (slash !== -1 && colon > slash) ||
    (questionMark !== -1 && colon > questionMark) ||
    (numberSign !== -1 && colon > numberSign) ||
    SAFE_PROTOCOL.test(value.slice(0, colon))
  ) {
    return normalizeUri(value);
  }
  return "";
}

// そのまま書いてよい ASCII の文字 (micromark-util-sanitize-uri の normalizeUri と同じ)
const URI_SAFE = /^[!#$&-;=?-Z_a-z~]$/;

function normalizeUri(value: string): string {
  return value.replace(/%[\da-z]{2}|[^]/giu, (m) => {
    if (m.length === 3 || URI_SAFE.test(m)) return m;
    try {
      return encodeURIComponent(m);
    } catch {
      // 対になっていないサロゲート
      return encodeURIComponent("�");
    }
  });
}

/** 木に属性を足す処理 (pipeline.ts が描く前に順に通す)。source は元テキスト */
export type MarkdownPass = (tree: MdRoot, source: string) => void;
