import type { SyntaxNode } from "@lezer/common";
import { decodeNamedCharacterReference } from "decode-named-character-reference";

import { boardMarkdownParser } from "./markdown-parser";

export type MdText = { type: "text"; value: string };
export type MdElement = {
  type: "element";
  tag: string;
  attrs: Record<string, string | number | boolean>;
  children: MdNode[];
  from?: number;
  to?: number;
};
export type MdNode = MdText | MdElement;
export type MdRoot = { type: "root"; children: MdElement[]; from: number; to: number };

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
      return element("p", node, {}, inline(node, src));
  }
}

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
  let value = node
    .getChildren("CodeText")
    .map((c) => src.slice(c.from, c.to))
    .join("");
  const marks = node.getChildren("CodeMark");
  const close = marks.length > 1 ? marks.at(-1)! : null;
  if (close) {
    // 改行を 1 つ足すだけにしないのは、CodeText が最後の行の改行を含まず、空の行だけのときは含むため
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

// TableCell のノードだけを数えないのは、lezer が空のセルにノードを作らないため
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

type InlineState = { src: string; out: MdNode[]; atLineStart: boolean; inLink: boolean };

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
      // <url> をリンクの文字の中の裸の URL のように文字のままにしないのは、書いた人がリンクにすると決めた形なため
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
      gap(src.slice(c.from, c.to), st);
      continue;
    }
    st.atLineStart = false;
  }
  gap(src.slice(pos, to), st);
}

function withOut(st: InlineState, el: MdElement, fill: () => void): MdElement {
  const out = st.out;
  st.out = el.children;
  fill();
  st.out = out;
  return el;
}

// 改行 1 つを CommonMark のように空白にしないのは、メモなので、書いた改行をそのまま見せるため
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
  let value = "";
  let pos = start;
  for (const q of c.getChildren("QuoteMark")) {
    value += src.slice(pos, q.from);
    pos = q.to;
  }
  value += src.slice(pos, end);
  value = value.replace(/\r?\n[ \t]*/g, " ");
  return /^ .*[^ ].* $/s.test(value) ? value.slice(1, -1) : value;
}

function link(c: SyntaxNode, st: InlineState) {
  const { src } = st;
  const marks = c.getChildren("LinkMark");
  const open = marks[0];
  const close = marks[1];
  const paren = marks[2];
  if (!open || !close || !paren || src.slice(paren.from, paren.to) !== "(") {
    gap(src.slice(c.from, open?.to ?? c.from), st);
    inlineRange(c, open?.to ?? c.from, close?.from ?? c.to, st);
    gap(src.slice(close?.from ?? c.to, c.to), st);
    return;
  }
  // 最初の URL ノードを使わないのは、リンクの文字の中の裸の URL も URL ノードなため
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

function autolinkHref(written: string): string {
  if (/^[a-z][-\w+.]*:/i.test(written)) return written;
  if (/^www\./i.test(written)) return `http://${written}`;
  if (written.includes("@")) return `mailto:${written}`;
  return written;
}

function unescape(value: string): string {
  return value.replace(
    /\\([!-/:-@[-`{-~])|&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][\da-z]*);/gi,
    (m, esc) => (esc === undefined ? decodeEntity(m) : (esc as string)),
  );
}

function decodeEntity(ref: string): string {
  const body = ref.slice(1, -1);
  if (body[0] !== "#") return decodeNamedCharacterReference(body) || ref;
  const hex = body[1] === "x" || body[1] === "X";
  const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return String.fromCodePoint(valid ? code : 0xfffd);
}

const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i;

function safeUrl(value: string): string {
  const colon = value.indexOf(":");
  const questionMark = value.indexOf("?");
  const numberSign = value.indexOf("#");
  const slash = value.indexOf("/");
  if (
    colon === -1 ||
    (slash !== -1 && colon > slash) ||
    (questionMark !== -1 && colon > questionMark) ||
    (numberSign !== -1 && colon > numberSign) ||
    SAFE_PROTOCOL.test(value.slice(0, colon))
  ) {
    return normalizeUri(value);
  }
  return "";
}

const URI_SAFE = /^[!#$&-;=?-Z_a-z~]$/;

function normalizeUri(value: string): string {
  return value.replace(/%[\da-z]{2}|[^]/giu, (m) => {
    if (m.length === 3 || URI_SAFE.test(m)) return m;
    try {
      return encodeURIComponent(m);
    } catch {
      return encodeURIComponent("�");
    }
  });
}

export type MarkdownPass = (tree: MdRoot, source: string) => void;
