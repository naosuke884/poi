import { TAG_ICON_FALLBACK, TAG_ICONS, type TagIcon } from "@shared/constants";

// chooseTagIcon ごと差し替えず fetch の形にするのは、キャッシュや答えの読み取りも本番と同じ道を通すため。
// 本物の Jev を開発環境から呼ばないのは、手元の操作やエージェントの確認のたびに有料の API を使い、ネットワークも要るため

type Candidate = keyof typeof TAG_ICONS;
const CANDIDATES = (Object.keys(TAG_ICONS) as Candidate[]).filter((i) => i !== TAG_ICON_FALLBACK);

// 別にキーワードの表を持たないのは、アイコンを足したときに表の更新を忘れても、説明から自然に引けるため。
// 長い語から試すのは、「家事」が先に「家」に当たって home にならないようにするため
const KEYWORDS: [string, Candidate][] = CANDIDATES.flatMap((icon) =>
  TAG_ICONS[icon].split("、").map((word): [string, Candidate] => [word.toLowerCase(), icon]),
).sort(([a], [b]) => b.length - a.length);

export function mockTagIcon(name: string): TagIcon {
  name = name.toLowerCase();
  const hit = KEYWORDS.find(([word]) => name.includes(word));
  if (hit) return hit[1];
  // 暗号学的ハッシュにしないのは、他のタグと見分けが付くよう散らせれば足りるため
  let hash = 0x811c9dc5;
  for (const ch of name) hash = Math.imul(hash ^ ch.codePointAt(0)!, 0x01000193);
  return CANDIDATES[(hash >>> 0) % CANDIDATES.length]!;
}

export const mockJev = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(init.body as string) as {
    questions: { icon: { instructions: { tag: string } } };
  };
  const choice = mockTagIcon(body.questions.icon.instructions.tag);
  return Response.json({ answers: { icon: { type: "choice", choice, confidence: 1 } } });
}) as unknown as typeof fetch;
