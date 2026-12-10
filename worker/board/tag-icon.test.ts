import { TAG_ICON_FALLBACK } from "@shared/constants";
import { describe, expect } from "vite-plus/test";

import { test } from "../d1-test";
import { createDb } from "../db";
import { tagIcon } from "./schema";
import { chooseTagIcon, tagIconKey } from "./tag-icon";

type Reply = { answer: unknown; status?: number } | "network" | "timeout";
type SentBody = {
  state: string;
  questions: { icon: { instructions: { tag: string }; criteria: Record<string, string> } };
};

/**
 * Jev の代わり (プロセスの外にあるので、ここだけ偽物にする)。送られた中身を控えて、タグの名前ごとに決めた返事
 * (無ければ other を確かに選んだ答え) を返す。返事は途中で変えられる (時間切れの後に答えが返るようになった、など)
 */
function fakeJev(replies: Record<string, Reply> = {}) {
  const sent: { auth: string | null; body: SentBody }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as SentBody;
    sent.push({ auth: new Headers(init.headers).get("authorization"), body });
    const reply = replies[body.questions.icon.instructions.tag] ?? choice("other", 1);
    if (reply === "network") throw new TypeError("network");
    if (reply === "timeout") throw new DOMException("timed out", "TimeoutError");
    return new Response(JSON.stringify({ answers: { icon: reply.answer } }), {
      status: reply.status ?? 200,
    });
  }) as unknown as typeof fetch;
  /** 問い合わせたタグの名前 (問い合わせた順) */
  const asked = () => sent.map((s) => s.body.questions.icon.instructions.tag);
  return { fetcher, sent, asked, replies };
}

function choice(icon: string, confidence = 0.98) {
  return { answer: { type: "choice", choice: icon, confidence } };
}

// キャッシュ (tag_icon) を読み書きするので、テストごとに空の D1 を使う
const it = test.extend("choose", async ({ db }) => {
  const orm = createDb(db);
  return (name: string, jev: ReturnType<typeof fakeJev>, { noKey = false } = {}) =>
    chooseTagIcon(orm, name, noKey ? undefined : "key", jev.fetcher);
});

describe("tagIconKey", () => {
  test("前後の空白を除き、小文字にする", () => {
    expect(tagIconKey("  React ")).toBe("react");
    expect(tagIconKey("買い物")).toBe("買い物");
  });
});

describe.concurrent("chooseTagIcon", () => {
  it("タグの名前だけを送り、選ばれたアイコンを返す", async ({ choose }) => {
    const jev = fakeJev({ 買い物: choice("shopping") });
    expect(await choose("買い物", jev)).toBe("shopping");
    expect(jev.sent).toHaveLength(1);
    expect(jev.sent[0]!.auth).toBe("Bearer key");
    const { body } = jev.sent[0]!;
    expect(body.state).toBe("");
    expect(body.questions.icon.instructions.tag).toBe("買い物");
    expect(Object.keys(body.questions.icon.criteria)).toContain("shopping");
  });

  it("キーが無ければ問い合わせずに、決まったアイコンにする", async ({ choose }) => {
    const jev = fakeJev({ 買い物: choice("shopping") });
    expect(await choose("買い物", jev, { noKey: true })).toBe(TAG_ICON_FALLBACK);
    expect(jev.sent).toHaveLength(0);
  });

  it.for([
    ["候補に無いアイコン", choice("rocket", 1)],
    ["自信の無い選択", choice("work", 0.2)],
    ["選択でない答え", { answer: { type: "score", score: 0.9 } }],
    ["エラーの応答", { ...choice("work", 1), status: 500 }],
  ] as const)("%sは使わない", async ([, reply], { choose }) => {
    expect(await choose("メモ", fakeJev({ メモ: reply }))).toBe(TAG_ICON_FALLBACK);
  });

  it("通信できなくても例外を投げない", async ({ choose }) => {
    expect(await choose("メモ", fakeJev({ メモ: "network" }))).toBe(TAG_ICON_FALLBACK);
  });

  it("一度答えた名前は、問い合わせずに前の答えを使う", async ({ choose }) => {
    const jev = fakeJev({ 買い物: choice("shopping") });
    expect(await choose("買い物", jev)).toBe("shopping");
    // 次に聞けば違う答えが返るとしても、前の答えのまま
    jev.replies["買い物"] = choice("food");
    expect(await choose("買い物", jev)).toBe("shopping");
    expect(jev.asked()).toEqual(["買い物"]);
  });

  it("大文字と小文字や前後の空白だけが違う名前は、正規化した名前で 1 度だけ問い合わせる", async ({
    choose,
  }) => {
    const jev = fakeJev({ vim: choice("code") });
    expect(await choose("Vim", jev)).toBe("code");
    expect(await choose("VIM", jev)).toBe("code");
    expect(await choose(" vim ", jev)).toBe("code");
    expect(jev.asked()).toEqual(["vim"]);
  });

  it.for([
    ["時間切れ", "timeout"],
    ["通信の失敗", "network"],
    ["エラーの応答", { ...choice("shopping"), status: 500 }],
    ["候補に無いアイコン", choice("rocket")],
  ] as const)(
    "%sで決まったアイコンにした名前は、次に問い合わせ直す",
    async ([, reply], { choose }) => {
      const jev = fakeJev({ 買い物: reply });
      expect(await choose("買い物", jev)).toBe(TAG_ICON_FALLBACK);
      jev.replies["買い物"] = choice("shopping");
      expect(await choose("買い物", jev)).toBe("shopping");
      expect(jev.asked()).toEqual(["買い物", "買い物"]);
    },
  );

  it("キーが無くて決まったアイコンにした名前は、キーがあれば問い合わせる", async ({ choose }) => {
    const jev = fakeJev({ 買い物: choice("shopping") });
    expect(await choose("買い物", jev, { noKey: true })).toBe(TAG_ICON_FALLBACK);
    expect(await choose("買い物", jev)).toBe("shopping");
  });

  it("Jev がどれでもないと答えた名前と自信の無い選択は、決まったアイコンのまま問い合わせ直さない", async ({
    choose,
  }) => {
    const jev = fakeJev({ あれ: choice("other", 1), これ: choice("work", 0.2) });
    expect(await choose("あれ", jev)).toBe(TAG_ICON_FALLBACK);
    expect(await choose("これ", jev)).toBe(TAG_ICON_FALLBACK);
    jev.replies["あれ"] = choice("work");
    jev.replies["これ"] = choice("work");
    expect(await choose("あれ", jev)).toBe(TAG_ICON_FALLBACK);
    expect(await choose("これ", jev)).toBe(TAG_ICON_FALLBACK);
    expect(jev.asked()).toEqual(["あれ", "これ"]);
  });

  it.for([
    ["Figma ", "brand-figma"],
    ["notion", "brand-notion"],
    ["SLACK", "brand-slack"],
    ["Linear", "brand-linear"],
    ["google drive", "brand-google-drive"],
    ["VS Code", "brand-vscode"],
    ["gh", "brand-github"],
    ["Twitter", "brand-x"],
  ] as const)(
    "名前がブランドと一致すれば、問い合わせもキャッシュもせずにロゴにする (%s)",
    async ([name, logo], { choose, db }) => {
      const jev = fakeJev();
      expect(await choose(name, jev)).toBe(logo);
      expect(jev.sent).toHaveLength(0);
      expect(await createDb(db).select().from(tagIcon).all()).toEqual([]);
    },
  );

  it("キーが無くても、名前がブランドと一致すればロゴにする", async ({ choose }) => {
    expect(await choose("Slack", fakeJev(), { noKey: true })).toBe("brand-slack");
  });

  it.for(["フィグマ", "ギットハブ", "drive", "Slack 連携"])(
    "ブランドと完全には一致しない名前 (%s) は、今までどおり問い合わせる",
    async (name, { choose }) => {
      const jev = fakeJev({ [tagIconKey(name)]: choice("work") });
      expect(await choose(name, jev)).toBe("work");
      expect(jev.asked()).toEqual([tagIconKey(name)]);
    },
  );

  it("ロゴは Jev の候補に入れない", async ({ choose }) => {
    const jev = fakeJev();
    await choose("買い物", jev);
    expect(Object.keys(jev.sent[0]!.body.questions.icon.criteria)).not.toContain("brand-slack");
  });
});
