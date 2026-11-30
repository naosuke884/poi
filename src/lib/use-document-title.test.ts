import { describe, expect, it } from "vite-plus/test";

import { documentTitle } from "./use-document-title";

describe("documentTitle", () => {
  it("ページ名があれば「ページ名 | poi」、無ければトップのタイトル (issue #121, #145)", () => {
    expect(documentTitle("利用規約")).toBe("利用規約 | poi");
    expect(documentTitle()).toBe("poi - メモの一時置き場");
  });
});
