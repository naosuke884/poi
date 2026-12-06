import type { Element, Root } from "hast";
import type { Plugin } from "unified";

import { TRAILING_BLANK_LINES } from "./markdown-blank-lines";
import { LIST_MARKER_SOURCE } from "./markdown-syntax";

/**
 * Markdown 表示のクリック位置から、元の Markdown テキストの位置 (エディタでカーソルを置く場所) を求める。
 *
 * 表示 (HTML) と元テキストは 1 対 1 ではない (`# ` や `- ` は消え、`<url>` は `<>` が消える) ので、
 * 見た目の座標をそのままエディタに渡すのではなく、パーサーが持っている元テキストの位置を使う:
 * 1. rehypeSourcePositions で各要素に元テキストの範囲 (data-pos="start-end") を付けておく
 * 2. クリックしたテキストノードとその中のオフセット (caretPositionFromPoint) から、その要素の範囲の中で
 *    テキストノードの文字列を順に探して位置を確定する (sourceOffsetAt)
 * 表示上のテキストはたいてい元テキストにそのまま含まれている。箇条書きの続き行のインデントと引用の `>` だけは
 * 元テキストにしか無いので、改行の直後に限って飛ばして合わせる (locateDisplayedText)。
 * 表示を縮めたリンク (markdown-link-labels.ts) は、その中をリンク全体を 1 つとして扱う。
 * エスケープ (`\*`) や文字参照 (`&amp;`) は表示の文字が元テキストに無いので対応が取れず、null になる
 * (呼び出し側が末尾などにフォールバックする。表示の文字から元の書き方を逆算するほどの価値は無い)
 */

/** 各要素に元テキストの範囲を data-pos="start-end" (文字列の index) として付ける rehype プラグイン */
export const rehypeSourcePositions: Plugin<[], Root> = () => (tree) => {
  const visit = (node: Root | Element) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      const start = child.position?.start.offset;
      const end = child.position?.end.offset;
      if (start !== undefined && end !== undefined) child.properties.dataPos = `${start}-${end}`;
      visit(child);
    }
  };
  visit(tree);
};

/**
 * クリックしたテキストノード (node) の offset 文字目に対応する、元テキスト (source) の位置。
 * 対応が取れなければ null (呼び出し側は末尾などにフォールバックする)。
 * node は data-pos を持つ要素の中にあること。同じ文字列が繰り返されていても、要素内のテキストノードを
 * 文書順に前から順番に探すので正しい方に当たる
 */
export function sourceOffsetAt(node: Node, offset: number, source: string): number | null {
  const owner = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
    "[data-pos]",
  );
  if (!owner) return null;
  const range = posRange(owner);
  if (!range) return null;
  const [start, end] = range;
  // 要素そのものに当たった (テキストの外: offset は子ノードの番号) ときは、その前にある本文テキストの終わり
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
    if (t === node) return start + indexInMap(map, offset, cursor);
    cursor = endOfMap(map, cursor);
  }
  return null;
}

// 要素の元テキストの先頭にある記号 (項目の `- ` / `1. `、見出しの `# `)。表示テキストは記号の後ろから探す
// (記号にも同じ文字が現れる `1. 1` などで、記号の中に当たらないように)
const LIST_ITEM_MARKER_RE = new RegExp(String.raw`^[ \t]*(?:${LIST_MARKER_SOURCE})[ \t]*`);
const HEADING_MARKER_RE = /^[ \t]*#{1,6}[ \t]*/;

/** 要素 el の元テキスト region の先頭にある記号の長さ (記号を持たない要素は 0) */
function markerLength(el: HTMLElement, region: string): number {
  // ``` のコードブロック (pre と中の code は同じ範囲): 1 行目の ``` と言語名を飛ばす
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

// 表示から省かれる行頭。引用の `>` (前の空白は何個でも、後ろの空白は 1 つ。入れ子は繰り返し) と、その後のインデント。
// 箇条書きの続き行はインデントだけ。最短で飛ばす (linePrefixLength) ので、コードの中身として残る空白や
// 引用符の直後に残る `>` は、飛ばす側ではなく表示の側に入る。
// 行の途中は飛ばさない。飛ばすと、同じ文字が後ろにもう一度あるときそちらに当たる。
// `(空白* > 空白?)*空白*` の正規表現にはしない。`>` とタブの繰り返しで、不一致のときに後戻りが指数的になる

/** s が表示から省かれる行頭だけか。空白と `>` 以外が混ざっていたら false */
function isLinePrefix(s: string): boolean {
  let i = 0;
  while (i < s.length) {
    if (s[i] === ">") {
      i++;
      if (s[i] === " " || s[i] === "\t") i++;
      continue;
    }
    if (s[i] !== " " && s[i] !== "\t") return false;
    let j = i;
    while (s[j] === " " || s[j] === "\t") j++;
    // この空白の後に `>` があるなら、その `>` は次の引用符。無ければ行末までのインデント
    if (s[j] === ">") {
      i = j;
      continue;
    }
    return j === s.length;
  }
  return true;
}

/**
 * region の cursor 以降で、表示テキスト text の各文字の位置。取れなければ null。
 * まずは部分文字列として探す。続きの行は元テキストだけ行頭にインデントや `>` があるので、
 * 表示が `a\nb` や ``` の中の `line1\nline2` のように改行を含むと、そのままでは見つからない。
 * そのときは改行の直後に限って行頭を飛ばして合わせる。行頭以外 (強調の `*` やリンクの URL) は飛ばさない
 */
function locateDisplayedText(region: string, text: string, cursor: number): number[] | null {
  const exact = region.indexOf(text, cursor);
  if (exact >= 0) return Array.from({ length: text.length }, (_, k) => exact + k);
  // 改行を含まないテキストは、行頭を飛ばさなくても indexOf で足りる (項目の 1 行目、強調の中など)。
  // ここでも飛ばすと、記号の中の同じ文字に当たる
  if (!text.includes("\n")) return null;
  for (
    let start = region.indexOf(text[0]!, cursor);
    start >= 0;
    start = region.indexOf(text[0]!, start + 1)
  ) {
    const map = alignSkippingLinePrefixes(region, text, start);
    if (map) return map;
  }
  return null;
}

/** text が region[start] から始まるものとして、行頭だけ飛ばして 1 文字ずつ対応づける */
function alignSkippingLinePrefixes(region: string, text: string, start: number): number[] | null {
  const map: number[] = [];
  let i = start;
  for (let j = 0; j < text.length; j++) {
    if (i < region.length && region[i] === text[j]) {
      map[j] = i;
      i++;
      continue;
    }
    // 飛ばしてよいのは、表示側でも改行を消費した直後 (続きの行の行頭) だけ
    if (j === 0 || text[j - 1] !== "\n") return null;
    const lineEnd = region.indexOf("\n", i);
    const sourceLine = region.slice(i, lineEnd < 0 ? region.length : lineEnd);
    const dispNl = text.indexOf("\n", j);
    const displayLine = text.slice(j, dispNl < 0 ? text.length : dispNl);
    const skip = linePrefixLength(sourceLine, displayLine);
    if (skip === null || skip === 0) return null;
    i += skip;
    if (i >= region.length || region[i] !== text[j]) return null;
    map[j] = i;
    i++;
  }
  return map;
}

/** displayLine が sourceLine の行頭記号の直後にあるときの、その記号の長さ。無ければ null */
function linePrefixLength(sourceLine: string, displayLine: string): number | null {
  // 空行は、行全体が行頭記号 (引用の `>` だけ、など) のときだけ対応する
  if (displayLine === "") return isLinePrefix(sourceLine) ? sourceLine.length : null;
  let from = 0;
  while (from <= sourceLine.length) {
    const at = sourceLine.indexOf(displayLine, from);
    if (at < 0) return null;
    if (isLinePrefix(sourceLine.slice(0, at))) return at;
    from = at + 1;
  }
  return null;
}

/** map 上の offset 文字目 (text の末尾ならその直後) の、region 上の位置 */
function indexInMap(map: number[], offset: number, fallback: number): number {
  if (map.length === 0) return fallback;
  if (offset <= 0) return map[0]!;
  if (offset >= map.length) return map[map.length - 1]! + 1;
  return map[offset]!;
}

/** map の最後の文字の直後。空なら fallback (カーソルを進めない) */
function endOfMap(map: number[], fallback: number): number {
  const last = map.at(-1);
  return last === undefined ? fallback : last + 1;
}

/**
 * t が表示を縮めたリンク (markdown-link-labels.ts の data-link-label) の中にあれば、そのリンクの元テキストの範囲。
 * 縮めた文字は元テキストに無いので、リンクの中は 1 文字ずつ対応させずにリンク全体を 1 つとして扱う
 */
function shortenedLinkRange(t: Text, owner: HTMLElement): [start: number, end: number] | null {
  const link = t.parentElement?.closest<HTMLElement>("[data-link-label]");
  return link && owner.contains(link) ? posRange(link) : null;
}

// react-markdown がブロック要素の間に入れる整形用の改行 (元テキストの範囲の外にあることがある)
const isFormatting = (t: Text) => t.data.trim() === "";

/** node の中 (node 自身を含む) で最後の本文テキストノード */
function lastTextNode(node: Node): Text | null {
  if (node instanceof Text) return isFormatting(node) ? null : node;
  for (let i = node.childNodes.length - 1; i >= 0; i--) {
    const t = lastTextNode(node.childNodes[i]!);
    if (t) return t;
  }
  return null;
}

/** 末尾の空行の空きの、行の数と 1 行の高さと上端 */
function trailingLines(el: HTMLElement) {
  const count = Math.max(1, Number(el.getAttribute("data-trailing-blank-lines")) || 1);
  const rect = el.getBoundingClientRect();
  return { count, height: rect.height / count, top: rect.top };
}

/** 末尾の空行の空き (範囲の先頭が start) の k 行目の先頭の、元テキストの位置 */
function trailingLineStart(source: string, start: number, k: number): number {
  let pos = start;
  for (let i = 0; i < k; i++) {
    const newline = source.indexOf("\n", pos);
    if (newline < 0) break;
    pos = newline + 1;
  }
  return pos;
}

/** 画面上の点 (clientX / clientY) に対応する元テキストの位置。root の外や対応が取れないときは null */
export function sourceOffsetAtPoint(
  root: HTMLElement,
  x: number,
  y: number,
  source: string,
): number | null {
  const doc = root.ownerDocument;
  // 末尾の空行の空きにはテキストが無い (キャレットは前の行の文字に寄る) ので、押した高さで何行目かを決める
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
    // Safari (caretPositionFromPoint が無い版)
    const range = doc.caretRangeFromPoint(x, y);
    if (range) ({ startContainer: node, startOffset: offset } = range);
  }
  if (!node || !root.contains(node)) return null;
  return sourceOffsetAt(node, offset, source);
}

/** 要素の data-pos="start-end" を読んだ元テキストの範囲 (無い・壊れているときは null) */
function posRange(el: HTMLElement): [start: number, end: number] | null {
  const [start, end] = (el.getAttribute("data-pos") ?? "").split("-").map(Number);
  if (start === undefined || end === undefined || Number.isNaN(start) || Number.isNaN(end))
    return null;
  return [start, end];
}

/** data-pos を持つ要素とその範囲 */
type Owner = { el: HTMLElement; start: number; end: number };

/**
 * 元テキストの位置 pos を範囲に含む要素のうち、いちばん内側 (範囲がいちばん狭い) のもの。
 * どれにも入らない (ブロックの間の空行など) ときは、範囲がいちばん近い要素で代用する
 */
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

/**
 * 元テキストの位置 pos が Markdown 表示のどの高さに描かれているか (client 座標の上端)。
 * sourceOffsetAt の逆向き: pos を含む要素を選び、その中のテキストノードを文書順に元テキストと
 * 突き合わせて該当する文字を探す (同じ手順なので、同じ文字列が繰り返されていても同じところに当たる)。
 * 文字まで辿れなければ要素の上端、表示が空 (data-pos がひとつも無い) なら null。
 * 同じ内容でもソースのまま (エディタ) とレンダリング後 (表示) では高さが違うので、
 * 編集の切り替えで見ていた場所を同じ高さに保つのに使う
 */
export function clientTopAtSourceOffset(
  root: HTMLElement,
  source: string,
  pos: number,
): number | null {
  const owner = ownerAtSourceOffset(root, pos);
  if (!owner) return null;
  if (owner.el.matches(TRAILING_BLANK_LINES)) {
    // 末尾の空行の空き: 何行目かは、範囲の先頭から pos までの改行の数
    const { count, height, top } = trailingLines(owner.el);
    const k = Math.min(count - 1, source.slice(owner.start, pos).split("\n").length - 1);
    return top + height * Math.max(0, k);
  }
  const region = source.slice(owner.start, owner.end);
  let cursor = markerLength(owner.el, region);
  // pos に届かないまま終わったら、最後に見たテキストノードの末尾で代用する (範囲の末尾の位置など)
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

/** テキストノードの offset 文字目が描かれている行の上端 (矩形が取れなければ null) */
function charTop(node: Text, offset: number): number | null {
  // 潰れた範囲は矩形が取れないことがあるので 1 文字ぶんの幅を持たせる (末尾なら手前の 1 文字)
  const at = Math.min(offset, Math.max(0, node.data.length - 1));
  const range = node.ownerDocument.createRange();
  range.setStart(node, at);
  range.setEnd(node, Math.min(at + 1, node.data.length));
  const rect = range.getBoundingClientRect();
  return rect.height > 0 ? rect.top : null;
}
