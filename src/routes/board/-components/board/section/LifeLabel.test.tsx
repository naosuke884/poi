// @vitest-environment jsdom
import { DAY_MS } from "@shared/constants";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { mount } from "@/lib/render-test";

import { LifeLabel } from "./LifeLabel";

type Props = Parameters<typeof LifeLabel>[0];

let container: HTMLElement | undefined;
let unmount = () => {};
const [props, setProps] = createSignal<Props>({ expiresAt: null });

afterEach(() => {
  unmount();
  unmount = () => {};
  container = undefined;
});

/** props で描く。2 回目からは描いたままの LifeLabel に新しい props を渡す (セクションの行と同じく) */
const render = (next: Props) => {
  setProps(next);
  flush();
  if (!container) ({ container, unmount } = mount(() => <LifeLabel {...props()} />));
  return container;
};

describe("LifeLabel", () => {
  const now = Date.parse("2026-09-28T00:00:00Z");
  const at = (daysLeft: number) => ({
    expiresAt: new Date(now + daysLeft * DAY_MS).toISOString(),
    now,
  });

  it("残りの日数を出す", () => {
    expect(render(at(6)).textContent).toBe("あと 6 日");
  });

  it("残り 1 日以下は、文字の色を変える", () => {
    const later = render(at(2)).querySelector("p")!.className;
    expect(render(at(1)).querySelector("p")!.className).not.toBe(later);
  });

  it("未保存のセクションは「新しいセクション」", () => {
    expect(render({ expiresAt: null, now }).textContent).toBe("新しいセクション");
  });

  it("保存して期限が付いたら、残りの日数に変わる", () => {
    render({ expiresAt: null, now });
    expect(render(at(30)).textContent).toBe("あと 30 日");
  });
});
