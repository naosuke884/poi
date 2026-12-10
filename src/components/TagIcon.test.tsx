import { TAG_BRAND_ICONS } from "@shared/constants";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { TagIconSvg } from "./TagIcon";

let unmount: () => void;

afterEach(() => {
  unmount();
});

const render = async (icon: Parameters<typeof TagIconSvg>[0]["icon"]) => {
  ({ unmount } = mount(() => <TagIconSvg icon={icon} size={14} />));
  await act();
  return [...document.querySelectorAll("svg path")];
};

describe("TagIconSvg", () => {
  it.for([...new Set(Object.values(TAG_BRAND_ICONS))])(
    "ブランドのロゴ (%s) は、other とは違う形で描く",
    async (icon) => {
      const other = (await render("other")).map((p) => p.getAttribute("d"));
      unmount();
      const logo = (await render(icon)).map((p) => p.getAttribute("d"));
      expect(logo.length).toBeGreaterThan(0);
      expect(logo).not.toEqual(other);
    },
  );

  it("Linear のロゴは線ではなく塗りで描く", async () => {
    const [path, ...rest] = await render("brand-linear");
    expect(rest).toHaveLength(0);
    expect(path!.getAttribute("fill")).toBe("currentColor");
    expect(path!.getAttribute("stroke")).toBe("none");
  });
});
