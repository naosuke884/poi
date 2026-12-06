// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { act, createTestRouter, mount } from "@/lib/render-test";

import { OfflineBanner } from "./OfflineBanner";

let router: ReturnType<typeof createTestRouter>;
let container: HTMLElement;
let unmount: () => void;
let onLine = true;

beforeAll(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
});

beforeEach(async () => {
  onLine = true;
  router = createTestRouter();
  const { WithRouter } = router;
  ({ container, unmount } = mount(() => (
    <WithRouter>
      <OfflineBanner />
    </WithRouter>
  )));
  await act();
});

afterEach(() => {
  unmount();
});

const goOnline = (value: boolean) =>
  act(async () => {
    onLine = value;
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });

describe("OfflineBanner", () => {
  it("ライブリージョンはオンラインの間も置いておき、オフラインで中にバナーを出す (issue #126)", async () => {
    const region = container.querySelector('[role="status"]');
    expect(region).not.toBeNull();
    expect(region?.textContent).toBe("");

    await goOnline(false);
    // 同じ入れ物の中に出る (挿入と同時の中身は読み上げられないことが多い)
    expect(container.querySelector('[role="status"]')).toBe(region);
    expect(region?.textContent).toMatch(/オフラインです/);
    // 入れ物の中に別のライブリージョン (Alert 既定の role="alert") を作らない
    expect(region?.querySelector('[role="alert"]')).toBeNull();

    await goOnline(true);
    expect(container.querySelector('[role="status"]')).toBe(region);
    expect(region?.textContent).toBe("");
    // オンラインに戻ったら、表示中のページのデータを 1 回取り直す
    expect(router.state.loads).toBe(1);
  });
});
