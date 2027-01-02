import type { MarkdownPass, MdElement, MdNode } from "./markdown-tree";

const SKIPPED_TAGS = new Set(["a", "code", "pre"]);

// 括弧で区切った番号 (`03(1234)5678`) と全角の数字をリンクにしないのは、日付や番号の書き方と見分けにくいため
const PHONE_RE = /(?<![\w+#]|\w[-.,])(?:\+81[ -]?[1-9]\d*|0[1-9]\d*)(?:-\d+)*(?!\w|[-.,]\d)/g;

const ELEVEN_DIGIT_PREFIX = /^(?:[5789]0|20)/;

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

// 桁の数を見ずに数字をつなげないのは、内線付きの番号 (`03-1234-5678-2`) を存在しない 11 桁の番号としてかけないため
function telNumber(written: string): string | null {
  const digits = written.replace(/\D/g, "");
  const international = written.startsWith("+");
  const national = digits.slice(international ? 2 : 1);
  const length = ELEVEN_DIGIT_PREFIX.test(national) ? 10 : 9;
  if (national.length !== length) return null;
  return international ? `+${digits}` : digits;
}
