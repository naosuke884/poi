import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { FeatureSections } from "./FeatureSections";

let unmount = () => {};

afterEach(() => {
  unmount();
  unmount = () => {};
  vi.restoreAllMocks();
});

describe("FeatureSections", () => {
  it("特徴の節を見出しと図で並べ、Solid の開発時の警告を出さない", async () => {
    const warn = vi.spyOn(console, "warn");
    let container: HTMLElement;
    ({ container, unmount } = mount(() => <FeatureSections />));
    await act();
    expect(container.querySelectorAll("section h2").length).toBeGreaterThan(0);
    expect(warn.mock.calls.map(([message]) => String(message))).not.toContainEqual(
      expect.stringMatching(/^\[[A-Z_]+\]/),
    );
  });
});
