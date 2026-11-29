// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { useFitAboveKeyboard } from "./use-fit-above-keyboard";

// ソフトキーボード は visual viewport の高さを変えて真似る。ページのスクロールは window.scrollBy で
// window.scrollY を動かし (ページの末尾の先へは動かない)、位置の基準 (親) の getBoundingClientRect に反映する

const INNER_HEIGHT = 800;
/** 位置の基準 (親) の高さ。欄はその下端から 4px 空けて開く */
const ANCHOR_HEIGHT = 30;

class FakeVisualViewport extends EventTarget {
  height = INNER_HEIGHT;
  offsetTop = 0;
  /** 画面下端から hidden px がキーボードで隠れた状態にして resize を飛ばす */
  openKeyboard(hidden: number) {
    this.height = INNER_HEIGHT - hidden;
    this.dispatchEvent(new Event("resize"));
  }
}

let vv: FakeVisualViewport;
let container: HTMLElement;
let root: Root;
let scrollY: number;
let maxScrollY: number;
/** 位置の基準 (親) の上端の、ページの先頭からの位置 */
let anchorPageTop: number;

function Popover() {
  const ref = useRef<HTMLDivElement>(null);
  useFitAboveKeyboard(ref);
  return (
    <div data-testid="anchor">
      <div ref={ref} data-testid="popover" />
    </div>
  );
}

const popover = () => container.querySelector<HTMLElement>('[data-testid="popover"]')!;
const visibleHeight = () => popover().style.getPropertyValue("--visible-height");

const originalRect = HTMLElement.prototype.getBoundingClientRect;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, "innerHeight", { value: INNER_HEIGHT, configurable: true });
});

beforeEach(() => {
  vv = new FakeVisualViewport();
  Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
  scrollY = 0;
  maxScrollY = 10_000;
  window.scrollBy = ((_x: number, y: number) => {
    scrollY = Math.max(0, Math.min(maxScrollY, scrollY + y));
  }) as typeof window.scrollBy;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.testid !== "anchor") return new DOMRect();
    return new DOMRect(0, anchorPageTop - scrollY, 300, ANCHOR_HEIGHT);
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});

const render = (pageTop: number) => {
  anchorPageTop = pageTop;
  return act(async () => root.render(<Popover />));
};

describe("useFitAboveKeyboard", () => {
  it("キーボードが開くと、欄の高さを見えている範囲の下端までに抑える", async () => {
    await render(70);
    // 親の下端 100 から 4px 空けて開き、見えている範囲の下端から 8px 空ける
    expect(visibleHeight()).toBe("688px");
    await act(async () => vv.openKeyboard(400));
    expect(visibleHeight()).toBe("288px");
    expect(popover().dataset.placement).toBe("bottom");
    expect(scrollY).toBe(0);
  });

  it("見えている高さが足りなければ、ページをスクロールして欄を持ち上げる", async () => {
    await render(270);
    await act(async () => vv.openKeyboard(400));
    // 見えている範囲は 0〜400。親の下端 300 からでは 88px しか見えないので、160px 見えるまで持ち上げる
    expect(scrollY).toBe(72);
    expect(visibleHeight()).toBe("160px");
    expect(popover().dataset.placement).toBe("bottom");
  });

  it("ページの末尾で持ち上げられず、上の方が広ければ上に開く", async () => {
    maxScrollY = 0;
    await render(570);
    await act(async () => vv.openKeyboard(200));
    // 下は見えていない。上は親の上端 570 から 4px と 8px を空けた分
    expect(popover().dataset.placement).toBe("top");
    expect(visibleHeight()).toBe("558px");
    expect(popover().style.getPropertyValue("--lift")).toBe("0px");
  });

  it("上に開くとき、親がキーボードの裏にあれば、欄の下端を見えている範囲の下端まで持ち上げる", async () => {
    maxScrollY = 0;
    await render(600);
    await act(async () => vv.openKeyboard(400));
    // 見えている範囲は 0〜400 (端から 8px 空けて 8〜392)。親の上端 600 から 4px 上の 596 を 392 まで持ち上げる
    expect(popover().dataset.placement).toBe("top");
    expect(popover().style.getPropertyValue("--lift")).toBe("204px");
    expect(visibleHeight()).toBe("384px");
  });

  it("指でスクロールし始めた後は、キーボードの開閉でページを引き戻さない", async () => {
    await render(270);
    window.dispatchEvent(new Event("touchmove"));
    await act(async () => vv.openKeyboard(400));
    expect(scrollY).toBe(0);
  });
});
