import { TAG_ICON_FALLBACK, TAG_ICONS } from "@shared/constants";
import { describe, expect, test } from "vite-plus/test";

import { mockJev, mockTagIcon } from "./jev-mock";

describe("mockTagIcon", () => {
  test("名前がアイコンの説明の語を含めば、そのアイコンを選ぶ", () => {
    expect(mockTagIcon("買い物")).toBe("shopping");
    expect(mockTagIcon("来週の買い物")).toBe("shopping");
    expect(mockTagIcon("仕事")).toBe("work");
  });

  test("大文字と小文字を区別せず、より長い語に当たるアイコンを選ぶ", () => {
    expect(mockTagIcon("git")).toBe("git");
    expect(mockTagIcon("SQL")).toBe("sql");
    expect(mockTagIcon("家事")).toBe("cleaning");
  });

  test("どの語も含まない名前にも、決まった (同じ名前には毎回同じ) アイコンを選び、other にはしない", () => {
    const names = ["xyzzy", "todo", "あとで", "qwerty", "週末"];
    const icons = names.map(mockTagIcon);
    expect(names.map(mockTagIcon)).toEqual(icons);
    for (const icon of icons) {
      expect(Object.keys(TAG_ICONS)).toContain(icon);
      expect(icon).not.toBe(TAG_ICON_FALLBACK);
    }
    // 名前ごとに散る (全部が同じアイコンにならない)
    expect(new Set(icons).size).toBeGreaterThan(1);
  });
});

test("mockJev は Jev と同じ形の答えを返す", async () => {
  const res = await mockJev("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    body: JSON.stringify({ questions: { icon: { instructions: { tag: "買い物" } } } }),
  });
  expect(await res.json()).toEqual({
    answers: { icon: { type: "choice", choice: "shopping", confidence: 1 } },
  });
});
