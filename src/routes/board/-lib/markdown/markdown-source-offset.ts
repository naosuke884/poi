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
    if (t === node) return Math.min(start + indexInMap(map, offset, cursor), end);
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

/**
 * region の cursor 以降で、表示テキスト text の各文字の位置。取れなければ null。
 * 続きの行は元テキストにだけ行頭のインデントや引用の `>` があるので、改行を含むテキストはそれを飛ばして合わせる
 */
function locateDisplayedText(region: string, text: string, cursor: number): number[] | null {
  const exact = region.indexOf(text, cursor);
  if (exact >= 0) return Array.from({ length: text.length }, (_, k) => exact + k);
  // 改行を含まないテキストでは行頭を飛ばさない。飛ばすと、記号の中の同じ文字に当たる
  if (!text.includes("\n")) return null;
  // 始まりは cursor の行の中だけで探す。後ろの行まで探すと、同じ行が並ぶ長いコードで合わないとき、
  // 行の数の 2 乗の回数だけ突き合わせることになる。段落の改行は remark-breaks で別のテキストに分かれるので、
  // 改行を含むテキストはコードの中身だけで、cursor の行から始まる
  const lineEnd = region.indexOf("\n", cursor);
  for (let start = cursor; start <= (lineEnd < 0 ? region.length : lineEnd); start++) {
    const map = alignSkippingLinePrefixes(region, text, start);
    if (map) return map;
  }
  return null;
}

/** text が region[start] から始まるものとして、行頭だけ飛ばして 1 文字ずつ対応づける */
function alignSkippingLinePrefixes(region: string, text: string, start: number): number[] | null {
  const map: number[] = [];
  let i = start;
  let j = 0;
  while (j < text.length) {
    // 行の途中は飛ばさない。飛ばすと、同じ文字が後ろにもう一度あるときそちらに当たる
    const atLineStart = j > 0 ? text[j - 1] === "\n" : i === 0 || region[i - 1] === "\n";
    if (atLineStart) {
      const prefix = linePrefix(lineFrom(region, i), lineFrom(text, j));
      if (!prefix) return null;
      i += prefix.skip;
      if (prefix.tabColumns > 0) {
        for (let k = 0; k < prefix.tabColumns; k++) map[j++] = i;
        i++;
        continue;
      }
    }
    // 表示の末尾の改行を先に除いて合わせることはしない。閉じたコードブロックではその改行も元テキストにあり、
    // 閉じているかどうかは表示からは分からない
    if (i === region.length && j === text.length - 1 && text[j] === "\n") {
      map[j] = i;
      break;
    }
    if (region[i] !== text[j]) return null;
    map[j++] = i++;
  }
  return map;
}

/** s の from 文字目からその行の終わり (改行の手前) まで */
function lineFrom(s: string, from: number): string {
  const end = s.indexOf("\n", from);
  return s.slice(from, end < 0 ? s.length : end);
}

/**
 * displayLine が sourceLine の行頭 (インデントと引用の `>`) の直後にあるときの、その行頭の長さ (skip)。無ければ null。
 * 行頭がタブを途中の列まで使ったときは、残りの列が空白になって表示される。その空白の数が tabColumns
 * (タブは skip の位置にあり、空白はどれもそのタブに対応する)
 */
function linePrefix(
  sourceLine: string,
  displayLine: string,
): { skip: number; tabColumns: number } | null {
  let at = 0;
  while (at < sourceLine.length && " \t>".includes(sourceLine[at]!)) at++;
  const spaces = displayLine.length - displayLine.replace(/^ {1,3}/, "").length;
  // 長い方から探す。短い方からだと、コードの中身の行頭の空白や `>` が箇条書きのインデントや引用符に当たる。
  // 正規表現 `(空白* > 空白?)*空白*` で行頭を確かめることもしない (不一致のときに後戻りが指数的になる)
  for (; at >= 0; at--) {
    if (sourceLine.startsWith(displayLine, at)) return { skip: at, tabColumns: 0 };
    if (sourceLine[at] !== "\t") continue;
    for (let k = spaces; k > 0; k--) {
      if (sourceLine.startsWith(displayLine.slice(k), at + 1)) return { skip: at, tabColumns: k };
    }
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

// 表示 (pipeline.ts / MarkdownView) でブロック要素の間に入る整形用の改行 (元テキストの範囲の外にあることがある)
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
