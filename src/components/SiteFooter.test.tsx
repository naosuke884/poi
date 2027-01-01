import { afterEach, describe, expect, it } from "vite-plus/test";

import { createTestRouter, mount } from "@/lib/render-test";

import { CONTACT_URL, X_URL } from "./contact";
import { SiteFooter } from "./SiteFooter";

let unmount: () => void;
afterEach(() => {
  unmount();
});

describe("SiteFooter", () => {
  it("「問い合わせ」のリンクから、問い合わせ先へのメールを書き始められる", () => {
    const { WithRouter } = createTestRouter();
    const mounted = mount(() => (
      <WithRouter>
        <SiteFooter />
      </WithRouter>
    ));
    unmount = mounted.unmount;
    const { container } = mounted;
    const contact = [...container.querySelectorAll("a")].find(
      (a) => a.textContent === "問い合わせ",
    );
    expect(contact?.getAttribute("href")).toBe(CONTACT_URL);
  });

  it("「問い合わせ」のすぐ後の「X」のリンクで、poi の X を新しいタブで開ける (HAY-313)", () => {
    const { WithRouter } = createTestRouter();
    const mounted = mount(() => (
      <WithRouter>
        <SiteFooter />
      </WithRouter>
    ));
    unmount = mounted.unmount;
    const links = [...mounted.container.querySelectorAll("a")];
    const x = links[links.findIndex((a) => a.textContent === "問い合わせ") + 1];
    expect(x?.textContent).toBe("X");
    expect(x?.getAttribute("href")).toBe(X_URL);
    expect(x?.getAttribute("target")).toBe("_blank");
    expect(x?.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
