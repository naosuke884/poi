// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vite-plus/test";

import { createTestRouter, mount } from "@/lib/render-test";

import { NotFound } from "./NotFound";

let container: HTMLElement;
let unmount = () => {};
afterEach(() => {
  unmount();
});

function renderNotFound() {
  const { WithRouter } = createTestRouter();
  ({ container, unmount } = mount(() => (
    <WithRouter>
      <NotFound />
    </WithRouter>
  )));
}

describe("NotFound", () => {
  it("見出しで見つからないことを伝え、文書のタイトルにも出す", () => {
    renderNotFound();
    const headings = [...container.querySelectorAll("h1")].map((h) => h.textContent);
    expect(headings).toEqual(["ページが見つかりません"]);
    expect(document.title).toBe("ページが見つかりません | poi");
  });

  it("トップのほか、ドキュメントや規約のページへも移れる (HAY-52)", () => {
    renderNotFound();
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/", "/docs/guide", "/terms", "/privacy"]));
  });
});
