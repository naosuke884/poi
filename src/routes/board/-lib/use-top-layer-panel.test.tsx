import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { useTopLayerPanel } from "./use-top-layer-panel";

// ソフトキーボードは visual viewport の高さを変えて真似る。スクロールは位置の基準 (親) の
// getBoundingClientRect をずらしてから scroll を飛ばす

const INNER_HEIGHT = 800;
const CLIENT_WIDTH = 400;
/** 位置の基準 (親) の左端・幅・高さ */
const ANCHOR_LEFT = 20;
const ANCHOR_WIDTH = 300;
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
let unmount = () => {};
/** 位置の基準 (親) の上端の、画面の上端からの位置 */
let anchorTop: number;

function Panel() {
  let ref: HTMLDivElement | undefined;
  useTopLayerPanel(() => ref);
  return (
    <div data-testid="anchor">
      <div ref={ref} data-testid="panel" />
    </div>
  );
}

const panel = () => container.querySelector<HTMLElement>('[data-testid="panel"]')!;
const variable = (name: string) => panel().style.getPropertyValue(name);

const originalRect = HTMLElement.prototype.getBoundingClientRect;

beforeAll(() => {
  Object.defineProperty(window, "innerHeight", { value: INNER_HEIGHT, configurable: true });
  Object.defineProperty(document.documentElement, "clientHeight", {
    value: INNER_HEIGHT,
    configurable: true,
  });
  Object.defineProperty(document.documentElement, "clientWidth", {
    value: CLIENT_WIDTH,
    configurable: true,
  });
});

beforeEach(() => {
  vv = new FakeVisualViewport();
  Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.testid !== "anchor") return new DOMRect();
    return new DOMRect(ANCHOR_LEFT, anchorTop, ANCHOR_WIDTH, ANCHOR_HEIGHT);
  };
});

afterEach(() => {
  unmount();
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});

const render = async (top: number) => {
  anchorTop = top;
  ({ container, unmount } = mount(() => <Panel />));
  await act();
};

describe("useTopLayerPanel", () => {
  it("下に場所があれば、親の右端にそろえて親の下に開き、画面の下端までの高さを渡す", async () => {
    await render(70);
    expect(panel().dataset.placement).toBe("bottom");
    // 親の右端 320 から画面の右端 400 まで
    expect(variable("--panel-right")).toBe("80px");
    expect(variable("--panel-width")).toBe("300px");
    // 親の下端 100 から 4px 空けて開き、画面の下端から 8px 空ける
    expect(variable("--panel-top")).toBe("104px");
    expect(variable("--panel-space")).toBe("688px");
  });

  it("下が狭く、上の方が広ければ上に開く", async () => {
    await render(600);
    expect(panel().dataset.placement).toBe("top");
    // 親の上端 600 の 4px 上に下端を置き、画面の上端から 8px 空ける
    expect(variable("--panel-bottom")).toBe("204px");
    expect(variable("--panel-space")).toBe("588px");
  });

  it("スクロールして親が動くと、付いていく", async () => {
    await render(70);
    anchorTop = 20;
    await act(async () => window.dispatchEvent(new Event("scroll")));
    expect(variable("--panel-top")).toBe("54px");
  });

  it("スクロールで下が狭くなっても、開いた向きは変えない", async () => {
    await render(500);
    expect(panel().dataset.placement).toBe("bottom");
    anchorTop = 600;
    await act(async () => window.dispatchEvent(new Event("scroll")));
    expect(panel().dataset.placement).toBe("bottom");
    expect(variable("--panel-top")).toBe("634px");
  });

  it("キーボードが開いて下が狭くなったら、見えている範囲の広い方 (上) に開き直す", async () => {
    await render(300);
    expect(panel().dataset.placement).toBe("bottom");
    await act(async () => vv.openKeyboard(300));
    // 見えている範囲は 0〜500。親の下は 500 - 330 - 12 = 158px しか無い
    expect(panel().dataset.placement).toBe("top");
    expect(variable("--panel-space")).toBe("288px");
  });

  it("キーボードが開くと、隠れた下端の高さと、見えている範囲の高さを渡す", async () => {
    await render(70);
    expect(variable("--keyboard-inset")).toBe("0px");
    expect(variable("--visible-height")).toBe("800px");
    await act(async () => vv.openKeyboard(300));
    expect(variable("--keyboard-inset")).toBe("300px");
    expect(variable("--visible-height")).toBe("500px");
  });
});
