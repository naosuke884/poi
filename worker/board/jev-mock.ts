import { TAG_ICON_FALLBACK, TAG_ICONS, type TagIcon } from "@shared/constants";

// 開発環境 (dev server) で Jev の代わりに答える、手元の Jev。問い合わせと同じ形の本文を受け取り、同じ形の答えを返すので、
// chooseTagIcon の fetcher に渡せばキャッシュや答えの読み取りは本番と同じ道を通る。
// 本物の Jev を開発環境から呼ばないのは、手元の操作やエージェントの確認のたびに有料の API を使い、ネットワークも要るため

type Candidate = keyof typeof TAG_ICONS;
const CANDIDATES = (Object.keys(TAG_ICONS) as Candidate[]).filter((i) => i !== TAG_ICON_FALLBACK);

// TAG_ICONS の説明 (「買い物、買うもの、ほしいもの」) の語を、そのアイコンのキーワードにする。
// 別にキーワードの表を持たないのは、アイコンを足したときに表の更新を忘れても、説明から自然に引けるため。
// 届く名前は小文字なので語も小文字にし、長い語から試す (「家事」が先に「家」に当たって home にならないように)
const KEYWORDS: [string, Candidate][] = CANDIDATES.flatMap((icon) =>
  TAG_ICONS[icon].split("、").map((word): [string, Candidate] => [word.toLowerCase(), icon]),
).sort(([a], [b]) => b.length - a.length);

/** モックが選ぶアイコン。名前がどれかの説明の語を含めばそのアイコン、無ければ名前から決まる (同じ名前には毎回同じ) アイコン */
export function mockTagIcon(name: string): TagIcon {
  name = name.toLowerCase();
  const hit = KEYWORDS.find(([word]) => name.includes(word));
  if (hit) return hit[1];
  // FNV-1a。他のタグと見分けが付くよう散らせれば足りる
  let hash = 0x811c9dc5;
  for (const ch of name) hash = Math.imul(hash ^ ch.codePointAt(0)!, 0x01000193);
  return CANDIDATES[(hash >>> 0) % CANDIDATES.length]!;
}

/** Jev の API の代わりの fetch。ネットワークには出ない */
export const mockJev = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(init.body as string) as {
    questions: { icon: { instructions: { tag: string } } };
  };
  const choice = mockTagIcon(body.questions.icon.instructions.tag);
  return Response.json({ answers: { icon: { type: "choice", choice, confidence: 1 } } });
}) as unknown as typeof fetch;
