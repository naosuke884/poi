import { describe, expect, it } from "vite-plus/test";

import { joinSectionsText } from "./section-export";

describe("joinSectionsText", () => {
  it("セクションを並びのまま、空行 1 つをはさんでつなぐ", () => {
    expect(joinSectionsText(["# 買い物\n- 牛乳", "- 卵\n- パン"])).toBe(
      "# 買い物\n- 牛乳\n\n- 卵\n- パン",
    );
  });

  it("各セクションの頭と末尾の空行は落とし、つなぎ目の空行を 1 つにする", () => {
    expect(joinSectionsText(["\n\na\n\n\n", "b\n"])).toBe("a\n\nb");
  });

  it("セクションの中の空行はそのまま残す", () => {
    expect(joinSectionsText(["a\n\n\nb"])).toBe("a\n\n\nb");
  });

  it("書いていない (空白と改行だけの) セクションは入れない", () => {
    expect(joinSectionsText(["a", "", "  \n ", "b"])).toBe("a\n\nb");
  });

  it("行頭の字下げは消さない", () => {
    expect(joinSectionsText(["  - 子の項目"])).toBe("  - 子の項目");
  });

  it("書いたセクションが無ければ空文字", () => {
    expect(joinSectionsText([])).toBe("");
    expect(joinSectionsText(["", "\n"])).toBe("");
  });
});
