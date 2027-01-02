import { TRAILING_BLANK_LINES } from "./markdown-blank-lines";
import { LIST_MARKER_SOURCE } from "./markdown-syntax";
import type { MarkdownPass, MdElement, MdRoot } from "./markdown-tree";

// 表示の座標をそのままエディタに渡さないのは、表示 (HTML) と元テキストが 1 対 1 ではない
// (`# ` や `- ` は消え、`<url>` は `<>` が消える) ため
export const addSourcePositions: MarkdownPass = (tree) => {
  const visit = (node: MdRoot | MdElement) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.from !== undefined && child.to !== undefined)
        child.attrs["data-pos"] = `${child.from}-${child.to}`;
      visit(child);
    }
  };
  visit(tree);
};

// エスケープ (`\*`) や文字参照 (`&amp;`) の元の書き方を表示の文字から逆算しないのは、そこまでの価値が無いため (null を返す)
export function sourceOffsetAt(node: Node, offset: number, source: string): number | null {
  const owner = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
    "[data-pos]",
  );
  if (!owner) return null;
  const range = posRange(owner);
  if (!range) return null;
  const [start, end] = range;
  if (!(node instanceof Text)) {
    for (let i = offset - 1; i >= 0; i--) {
      const t = lastTextNode(node.childNodes[i]!);
      if (t) return sourceOffsetAt(t, t.data.length, source);
    }
    return start;
  }
  if (isFormatting(node)) return null;
  const region = source.slice(start, end);
  let cursor = markerLength(owner, region);
  const walker = owner.ownerDocument.createTreeWalker(owner, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    if (isFormatting(t)) continue;
    const link = shortenedLinkRange(t, owner);
    if (link) {
      if (t === node) return link[0];
      cursor = link[1] - start;
      continue;
    }
    const map = locateDisplayedText(region, t.data, cursor);
    if (!map) return null;
    if (t === node) return Math.min(start + indexInMap(map, offset, cursor), end);
    cursor = endOfMap(map, cursor);
  }
  return null;
}

// 表示テキストを要素の元テキストの先頭から探さないのは、記号にも同じ文字が現れる `1. 1` などで、記号の中に当たるため
const LIST_ITEM_MARKER_RE = new RegExp(String.raw`^[ \t]*(?:${LIST_MARKER_SOURCE})[ \t]*`);
const HEADING_MARKER_RE = /^[ \t]*#{1,6}[ \t]*/;

function markerLength(el: HTMLElement, region: string): number {
  if (el.tagName === "PRE" || (el.tagName === "CODE" && el.parentElement?.tagName === "PRE"))
    return region.indexOf("\n") + 1;
  const re =
    el.tagName === "LI"
      ? LIST_ITEM_MARKER_RE
      : /^H[1-6]$/.test(el.tagName)
        ? HEADING_MARKER_RE
        : null;
  return re?.exec(region)?.[0].length ?? 0;
}

function locateDisplayedText(region: string, text: string, cursor: number): number[] | null {
  const exact = region.indexOf(text, cursor);
  if (exact >= 0) return Array.from({ length: text.length }, (_, k) => exact + k);
  // 改行を含まないテキストで行頭を飛ばさないのは、飛ばすと記号の中の同じ文字に当たるため
  if (!text.includes("\n")) return null;
  // 始まりを後ろの行まで探さないのは、同じ行が並ぶ長いコードで合わないとき、行の数の 2 乗の回数だけ突き合わせることに
  // なるため (段落の改行は <br> で別のテキストに分かれるので、改行を含むテキストはコードの中身だけで、cursor の行から始まる)
  const lineEnd = region.indexOf("\n", cursor);
  for (let start = cursor; start <= (lineEnd < 0 ? region.length : lineEnd); start++) {
    const map = alignSkippingLinePrefixes(region, text, start);
    if (map) return map;
  }
  return null;
}

function alignSkippingLinePrefixes(region: string, text: string, start: number): number[] | null {
  const map: number[] = [];
  let i = start;
  let j = 0;
  while (j < text.length) {
    // 行の途中を飛ばさないのは、同じ文字が後ろにもう一度あるときそちらに当たるため
    const atLineStart = j > 0 ? text[j - 1] === "\n" : i === 0 || region[i - 1] === "\n";
    if (atLineStart) {
      const skip = linePrefix(lineFrom(region, i), lineFrom(text, j));
      if (skip === null) return null;
      i += skip;
    }
    // 表示の末尾の改行を先に除いて合わせないのは、閉じたコードブロックではその改行も元テキストにあり、
    // 閉じているかどうかは表示からは分からないため
    if (i === region.length && j === text.length - 1 && text[j] === "\n") {
      map[j] = i;
      break;
    }
    if (region[i] !== text[j]) return null;
    map[j++] = i++;
  }
  return map;
}

function lineFrom(s: string, from: number): string {
  const end = s.indexOf("\n", from);
  return s.slice(from, end < 0 ? s.length : end);
}

function linePrefix(sourceLine: string, displayLine: string): number | null {
  let at = 0;
  while (at < sourceLine.length && " \t>".includes(sourceLine[at]!)) at++;
  // 短い方から探さないのは、コードの中身の行頭の空白や `>` が箇条書きのインデントや引用符に当たるため。
  // 正規表現 `(空白* > 空白?)*空白*` で行頭を確かめないのは、不一致のときに後戻りが指数的になるため
  for (; at >= 0; at--) {
    if (sourceLine.startsWith(displayLine, at)) return at;
  }
  return null;
}

function indexInMap(map: number[], offset: number, fallback: number): number {
  if (map.length === 0) return fallback;
  if (offset <= 0) return map[0]!;
  if (offset >= map.length) return map[map.length - 1]! + 1;
  return map[offset]!;
}

function endOfMap(map: number[], fallback: number): number {
  const last = map.at(-1);
  return last === undefined ? fallback : last + 1;
}

// 縮めたリンクの中を 1 文字ずつ対応させないのは、縮めた文字が元テキストに無いため
function shortenedLinkRange(t: Text, owner: HTMLElement): [start: number, end: number] | null {
  const link = t.parentElement?.closest<HTMLElement>("[data-link-label]");
  return link && owner.contains(link) ? posRange(link) : null;
}

// 空白だけのテキストを元テキストと突き合わせないのは、チェックボックスの後ろの空白 (markdown-tree.ts) が
// 元テキストにそのままの形では無いため
const isFormatting = (t: Text) => t.data.trim() === "";

function lastTextNode(node: Node): Text | null {
  if (node instanceof Text) return isFormatting(node) ? null : node;
  for (let i = node.childNodes.length - 1; i >= 0; i--) {
    const t = lastTextNode(node.childNodes[i]!);
    if (t) return t;
  }
  return null;
}

function trailingLines(el: HTMLElement) {
  const count = Math.max(1, Number(el.getAttribute("data-trailing-blank-lines")) || 1);
  const rect = el.getBoundingClientRect();
  return { count, height: rect.height / count, top: rect.top };
}

function trailingLineStart(source: string, start: number, k: number): number {
  let pos = start;
  for (let i = 0; i < k; i++) {
    const newline = source.indexOf("\n", pos);
    if (newline < 0) break;
    pos = newline + 1;
  }
  return pos;
}

export function sourceOffsetAtPoint(
  root: HTMLElement,
  x: number,
  y: number,
  source: string,
): number | null {
  const doc = root.ownerDocument;
  // 末尾の空行の空きでキャレットの位置を使わないのは、空きにはテキストが無く、キャレットが前の行の文字に寄るため
  const spacer = doc.elementFromPoint?.(x, y)?.closest<HTMLElement>(TRAILING_BLANK_LINES);
  const spacerRange = spacer && root.contains(spacer) ? posRange(spacer) : null;
  if (spacer && spacerRange) {
    const { count, height, top } = trailingLines(spacer);
    const k = Math.min(count - 1, Math.max(0, Math.floor((y - top) / (height || 1))));
    return trailingLineStart(source, spacerRange[0], k);
  }
  let node: Node | null = null;
  let offset = 0;
  if (typeof doc.caretPositionFromPoint === "function") {
    const caret = doc.caretPositionFromPoint(x, y);
    if (caret) ({ offsetNode: node, offset } = caret);
  } else if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) ({ startContainer: node, startOffset: offset } = range);
  }
  if (!node || !root.contains(node)) return null;
  return sourceOffsetAt(node, offset, source);
}

function posRange(el: HTMLElement): [start: number, end: number] | null {
  const [start, end] = (el.getAttribute("data-pos") ?? "").split("-").map(Number);
  if (start === undefined || end === undefined || Number.isNaN(start) || Number.isNaN(end))
    return null;
  return [start, end];
}

type Owner = { el: HTMLElement; start: number; end: number };

function ownerAtSourceOffset(root: HTMLElement, pos: number): Owner | null {
  let best: Owner | null = null;
  let fallback: Owner | null = null;
  const distance = (o: Owner) => Math.max(o.start - pos, pos - o.end, 0);
  for (const el of root.querySelectorAll<HTMLElement>("[data-pos]")) {
    const range = posRange(el);
    if (!range) continue;
    const [start, end] = range;
    const owner = { el, start, end };
    if (pos < start || pos > end) {
      if (!fallback || distance(owner) < distance(fallback)) fallback = owner;
      continue;
    }
    if (!best || end - start < best.end - best.start) best = owner;
  }
  return best ?? fallback;
}

export function clientTopAtSourceOffset(
  root: HTMLElement,
  source: string,
  pos: number,
): number | null {
  const owner = ownerAtSourceOffset(root, pos);
  if (!owner) return null;
  if (owner.el.matches(TRAILING_BLANK_LINES)) {
    const { count, height, top } = trailingLines(owner.el);
    const k = Math.min(count - 1, source.slice(owner.start, pos).split("\n").length - 1);
    return top + height * Math.max(0, k);
  }
  const region = source.slice(owner.start, owner.end);
  let cursor = markerLength(owner.el, region);
  let found: { node: Text; offset: number } | null = null;
  const walker = owner.el.ownerDocument.createTreeWalker(owner.el, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    if (isFormatting(t)) continue;
    const link = shortenedLinkRange(t, owner.el);
    if (link) {
      found = { node: t, offset: pos <= link[0] ? 0 : t.data.length };
      if (pos <= link[1]) break;
      cursor = link[1] - owner.start;
      continue;
    }
    const map = locateDisplayedText(region, t.data, cursor);
    if (!map) break;
    const last = map.at(-1);
    if (last === undefined) continue;
    const rel = pos - owner.start;
    if (rel <= last + 1) {
      let at = map.length;
      for (let k = 0; k < map.length; k++) {
        if (map[k]! >= rel) {
          at = k;
          break;
        }
      }
      found = { node: t, offset: at };
      break;
    }
    found = { node: t, offset: t.data.length };
    cursor = last + 1;
  }
  return (found && charTop(found.node, found.offset)) ?? owner.el.getBoundingClientRect().top;
}

function charTop(node: Text, offset: number): number | null {
  // 潰れた範囲にしないのは、矩形が取れないことがあるため (末尾なら手前の 1 文字を使う)
  const at = Math.min(offset, Math.max(0, node.data.length - 1));
  const range = node.ownerDocument.createRange();
  range.setStart(node, at);
  range.setEnd(node, Math.min(at + 1, node.data.length));
  const rect = range.getBoundingClientRect();
  return rect.height > 0 ? rect.top : null;
}
