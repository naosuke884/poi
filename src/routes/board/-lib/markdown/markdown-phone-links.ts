import type { MarkdownPass, MdElement, MdNode } from "./markdown-tree";

/** 中の文字をリンクにしない要素 (すでにリンクの文字と、コード) */
const SKIPPED_TAGS = new Set(["a", "code", "pre"]);

// 0 から始まる国内の番号と、+81 から始まる番号。区切りは - だけ。
// 前後に英数字か、英数字に続く - . , があるもの (日付・金額・品番・長い番号の一部) と、# の後 (タグ) は対象外
const PHONE_RE = /(?<![\w+#]|\w[-.,])(?:\+81[ -]?[1-9]\d*|0[1-9]\d*)(?:-\d+)*(?!\w|[-.,]\d)/g;

// 11 桁 (0 を除いて 10 桁) になる番号の頭: 携帯 (070・080・090)、IP 電話 (050)、0800、020。ほかは 10 桁
const ELEVEN_DIGIT_PREFIX = /^(?:[5789]0|20)/;

/**
 * 本文の電話番号を tel: のリンクにする処理 (スマホなどタッチ操作の端末の表示だけで使う)。
 * 表示の文字は書いたままで、href には数字と先頭の + だけを入れる。
 * - 対象は 0 から始まる 10〜11 桁の番号と、+81 から始まる番号 (0 を除いて 9〜10 桁)。桁の数は番号の頭で決まる
 * - 括弧で区切った番号 (`03(1234)5678`) と全角の数字は対象外 (日付や番号の書き方と見分けにくいため)
 * - リンクの中 ([電話](tel:…) を含む) とコードの中は変えない
 */
export const linkPhoneNumbers: MarkdownPass = (tree) => {
  const visit = (el: MdElement) => {
    if (SKIPPED_TAGS.has(el.tag)) return;
    el.children = el.children.flatMap((child) => {
      if (child.type === "text") return splitPhoneNumbers(child.value);
      visit(child);
      return [child];
    });
  };
  tree.children.forEach(visit);
};

function splitPhoneNumbers(value: string): MdNode[] {
  const out: MdNode[] = [];
  let pos = 0;
  for (const m of value.matchAll(PHONE_RE)) {
    const written = m[0];
    const tel = telNumber(written);
    if (!tel) continue;
    if (m.index > pos) out.push({ type: "text", value: value.slice(pos, m.index) });
    out.push({
      type: "element",
      tag: "a",
      attrs: { href: `tel:${tel}` },
      children: [{ type: "text", value: written }],
    });
    pos = m.index + written.length;
  }
  if (pos === 0) return [{ type: "text", value }];
  if (pos < value.length) out.push({ type: "text", value: value.slice(pos) });
  return out;
}

/**
 * tel: に入れる番号 (数字と先頭の +)。桁の数が番号の頭に合わなければ null
 * (`03-1234-5678-2` のような内線付きの番号を、存在しない 11 桁の番号としてかけないように)
 */
function telNumber(written: string): string | null {
  const digits = written.replace(/\D/g, "");
  const international = written.startsWith("+");
  // 0 または 81 を除いた番号
  const national = digits.slice(international ? 2 : 1);
  const length = ELEVEN_DIGIT_PREFIX.test(national) ? 10 : 9;
  if (national.length !== length) return null;
  return international ? `+${digits}` : digits;
}
