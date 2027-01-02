// 正規表現でタグを探したり名前ごとに探し直したりせず、前から 1 回だけ読むのは、閉じないタグや引用符が並ぶページで、
// 探し直すたびに末尾まで読んで CPU を使い切る (1 回の取得で秒単位) うえ、= の直後でない引用符を値の始まりと取り違えたり、
// 別のタグの属性値やコメント・script の中の <title> を拾ったりするため

export const TITLE_MAX_LENGTH = 200;

export type LinkPreview = { title: string; siteName: string | null };

// 書記素に分ける前に切らないと、長い題名で CPU を使う
const RAW_MAX_LENGTH = TITLE_MAX_LENGTH * 16;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};

// 番号どおりの文字にしないのは、古いページが「&#151;」などでダッシュや引用符を書いていて、見えない制御文字になるため
const C1_REPLACEMENTS: Record<number, string> = {
  0x80: "€",
  0x82: "‚",
  0x83: "ƒ",
  0x84: "„",
  0x85: "…",
  0x86: "†",
  0x87: "‡",
  0x88: "ˆ",
  0x89: "‰",
  0x8a: "Š",
  0x8b: "‹",
  0x8c: "Œ",
  0x8e: "Ž",
  0x91: "‘",
  0x92: "’",
  0x93: "“",
  0x94: "”",
  0x95: "•",
  0x96: "–",
  0x97: "—",
  0x98: "˜",
  0x99: "™",
  0x9a: "š",
  0x9b: "›",
  0x9c: "œ",
  0x9e: "ž",
  0x9f: "Ÿ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] !== "#") {
      // NAMED_ENTITIES[name] だけで引かないのは、Object から受け継いだ constructor などを拾うため
      const name = body.toLowerCase();
      return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name]! : whole;
    }
    const code =
      body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
    if (!Number.isFinite(code) || code > 0x10ffff) return whole;
    const c1 = C1_REPLACEMENTS[code];
    if (c1 !== undefined) return c1;
    return code === 0 || (code >= 0xd800 && code <= 0xdfff) ? "�" : String.fromCodePoint(code);
  });
}

const isSpace = (c: string | undefined) =>
  c === " " || c === "\t" || c === "\n" || c === "\f" || c === "\r";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// UTF-16 の長さやコードポイントで切らないのは、絵文字や 👨‍👩‍👧、濁点の合成が割れるため。
// 文字参照を切った後で戻さないのは、&#32; や &nbsp; で書いた空白を詰められず、切るところで文字参照を割るため
export function clean(text: string): string {
  const normalized = decodeEntities(text)
    .replace(/[\t\n\f\r ]+/g, " ")
    .replace(/^ | $/g, "");
  if (!/\S/u.test(normalized)) return "";
  const cut = normalized.length > RAW_MAX_LENGTH;
  const chars: string[] = [];
  for (const { segment } of graphemes.segment(normalized.slice(0, RAW_MAX_LENGTH))) {
    if (chars.length > TITLE_MAX_LENGTH) break;
    chars.push(segment);
  }
  if (chars.length <= TITLE_MAX_LENGTH && !cut) return chars.join("");
  // 最後の 1 文字を残さないのは、途中で切れていることがあるため
  return `${chars.slice(0, Math.min(TITLE_MAX_LENGTH - 1, chars.length - 1)).join("")}…`;
}

function readAttributes(
  html: string,
  start: number,
): { attrs: Map<string, string>; end: number } | null {
  const attrs = new Map<string, string>();
  let i = start;
  while (i < html.length) {
    const c = html[i];
    if (c === ">") return { attrs, end: i + 1 };
    if (isSpace(c) || c === "/") {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < html.length && !isSpace(html[j]) && !"/>=".includes(html[j]!)) j++;
    const name = html.slice(i, j).toLowerCase();
    let k = j;
    while (isSpace(html[k])) k++;
    let value = "";
    if (html[k] === "=") {
      k++;
      while (isSpace(html[k])) k++;
      const quote = html[k];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, k + 1);
        if (close < 0) return null;
        value = html.slice(k + 1, close);
        k = close + 1;
      } else {
        let e = k;
        while (e < html.length && !isSpace(html[e]) && html[e] !== ">") e++;
        value = html.slice(k, e);
        k = e;
      }
      i = k;
    } else {
      i = j;
    }
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return null;
}

const RAW_TEXT = new Set([
  "script",
  "style",
  "textarea",
  "noscript",
  "template",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
]);

const HEAD_END = /<\/head(?=[\t\n\f\r />])/iy;

// --> と --!> をそれぞれ末尾まで探さないのは、片方しか使わないページでコメントのたびに末尾まで読み、
// コメントの多いページで CPU を使い切るため
function commentEnd(html: string, from: number): number {
  for (let k = html.indexOf("--", from); k >= 0; k = html.indexOf("--", k + 1)) {
    if (html[k + 2] === ">") return k + 3;
    if (html.startsWith("!>", k + 2)) return k + 4;
  }
  return -1;
}

// html を丸ごと小文字にした写しを作らないのは、長いページで CPU を使い、İ などは長さが変わるため
function endTagAt(html: string, name: string, from: number): number {
  // \\s で区切らないのは、全角の空白や NBSP でも区切ってしまうため
  const re = new RegExp(`</${name}(?=[\\t\\n\\f\\r />]|$)`, "gi");
  re.lastIndex = from;
  return re.exec(html)?.index ?? -1;
}

function scanHead(html: string): { metas: Map<string, string>[]; title: string | null } {
  const metas: Map<string, string>[] = [];
  let title: string | null = null;
  let i = 0;
  for (;;) {
    const lt = html.indexOf("<", i);
    if (lt < 0) break;
    const next = html[lt + 1];
    if (html.startsWith("<!--", lt)) {
      if (html[lt + 4] === ">") i = lt + 5;
      else if (html.startsWith("->", lt + 4)) i = lt + 6;
      else {
        const end = commentEnd(html, lt + 4);
        if (end < 0) break;
        i = end;
      }
      continue;
    }
    if (next === "/") {
      const end = html.indexOf(">", lt);
      if (end < 0) break;
      HEAD_END.lastIndex = lt;
      if (HEAD_END.test(html)) break;
      i = end + 1;
      continue;
    }
    if (next === "!" || next === "?") {
      const end = html.indexOf(">", lt);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (next === undefined || !/[a-z]/i.test(next)) {
      i = lt + 1;
      continue;
    }
    let j = lt + 2;
    while (j < html.length && !isSpace(html[j]) && html[j] !== "/" && html[j] !== ">") j++;
    const name = html.slice(lt + 1, j).toLowerCase();
    if (name === "body") break;
    const tag = readAttributes(html, j);
    if (!tag) break;
    i = tag.end;
    if (name === "meta") {
      metas.push(tag.attrs);
    } else if (name === "title" || RAW_TEXT.has(name)) {
      const close = endTagAt(html, name, tag.end);
      if (close < 0) break;
      if (name === "title" && title === null) title = html.slice(tag.end, close);
      i = close;
    }
  }
  return { metas, title };
}

const PREVIEW_KEYS = new Set(["og:title", "twitter:title", "og:site_name"]);

function previewMetas(metas: Map<string, string>[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const attrs of metas) {
    const key = (attrs.get("property") || attrs.get("name"))?.toLowerCase();
    if (!key || !PREVIEW_KEYS.has(key) || found.has(key)) continue;
    const content = clean(attrs.get("content") ?? "");
    if (content !== "") found.set(key, content);
  }
  return found;
}

export function parsePreview(html: string): LinkPreview | null {
  const head = scanHead(html);
  const meta = previewMetas(head.metas);
  const title =
    meta.get("og:title") ??
    meta.get("twitter:title") ??
    (head.title === null ? "" : clean(head.title));
  if (title === "") return null;
  return { title, siteName: meta.get("og:site_name") ?? null };
}

function encodingOf(label: string): string | null {
  try {
    return new TextDecoder(label.trim()).encoding;
  } catch {
    return null;
  }
}

export function charsetOf(contentType: string | null, head: string): string {
  const charsetIn = (text: string) => /charset\s*=\s*["']?([\w-]+)/i.exec(text)?.[1];
  const headerLabel = charsetIn(contentType ?? "");
  const fromHeader = headerLabel === undefined ? null : encodingOf(headerLabel);
  if (fromHeader) return fromHeader;
  for (const attrs of scanHead(head).metas) {
    const label =
      attrs.get("charset") ??
      (attrs.get("http-equiv")?.toLowerCase() === "content-type"
        ? charsetIn(attrs.get("content") ?? "")
        : undefined);
    const encoding = label === undefined ? null : encodingOf(label);
    if (!encoding) continue;
    // <meta> の UTF-16 をそのまま使わないのは、その <meta> を ASCII として読めた時点で UTF-16 ではないため
    if (encoding.startsWith("utf-16")) return "utf-8";
    return encoding === "x-user-defined" ? "windows-1252" : encoding;
  }
  return "utf-8";
}
