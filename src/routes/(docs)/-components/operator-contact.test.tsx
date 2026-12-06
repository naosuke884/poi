// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vite-plus/test";

import { CONTACT_EMAIL, CONTACT_URL, OPERATOR_NAME } from "@/components/contact";
import { createTestRouter, mount } from "@/lib/render-test";

import { Route as PrivacyRoute } from "../privacy";
import { Route as TermsRoute } from "../terms";

let container: HTMLElement;
let unmount = () => {};
afterEach(() => {
  unmount();
});

const pages = [
  ["プライバシーポリシー", PrivacyRoute.options.component],
  ["利用規約", TermsRoute.options.component],
] as const;

describe("運営者と問い合わせ先", () => {
  it.each(pages)("%sに運営者の名前と問い合わせ先が書いてある (HAY-222)", (_name, Page) => {
    if (!Page) throw new Error("ページが無い");
    const { WithRouter } = createTestRouter();
    ({ container, unmount } = mount(() => (
      <WithRouter>
        <Page />
      </WithRouter>
    )));
    const text = container.textContent?.replace(/\s+/g, " ") ?? "";
    expect(text).toContain(`本サービスは ${OPERATOR_NAME} (個人) が運営しています`);
    expect(text).toContain(CONTACT_EMAIL);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain(CONTACT_URL);
  });
});
