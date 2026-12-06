// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vite-plus/test";

import { createTestRouter, mount } from "@/lib/render-test";

import { DocPage } from "./DocPage";

let unmount: () => void;
afterEach(() => {
  unmount();
});

describe("DocPage", () => {
  it("フッターを出し、もう一方の規約へ移れるようにする (issue #139)", () => {
    const { WithRouter } = createTestRouter();
    const mounted = mount(() => (
      <WithRouter>
        <DocPage title="利用規約" updatedAt="2026 年 9 月 24 日">
          <p>本文</p>
        </DocPage>
      </WithRouter>
    ));
    unmount = mounted.unmount;
    const { container } = mounted;
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/", "/terms", "/privacy"]));
    expect(document.title).toBe("利用規約 | poi");
  });
});
