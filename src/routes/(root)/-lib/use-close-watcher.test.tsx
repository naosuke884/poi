// @vitest-environment jsdom
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { actSync, mount } from "@/lib/render-test";

import { useCloseWatcher } from "./use-close-watcher";

/** ブラウザの CloseWatcher の代わり。作られたものを記録し、戻る操作は requestClose で真似る */
class FakeCloseWatcher {
  static instances: FakeCloseWatcher[] = [];
  onclose: (() => void) | null = null;
  destroyed = false;
  constructor() {
    FakeCloseWatcher.instances.push(this);
  }
  requestClose() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.onclose?.();
  }
  destroy() {
    this.destroyed = true;
  }
}

// Modal と同じく、開閉と onClose を props で受け取って渡す
function Probe(props: { opened: boolean; onClose: () => void }) {
  useCloseWatcher(
    () => props.opened,
    () => props.onClose(),
  );
  return null;
}

// テストから変える props (モジュールの外から書けるように、部品の外で作る)
const [opened, setOpened] = createSignal(false);
// 関数をそのまま渡すと「派生する値」の形になるので、関数を返す関数で包む
const [onCloseProp, setOnCloseProp] = createSignal<() => void>(() => () => {});

let unmount = () => {};
/** 初めは描き、2 回目からは描いたものの props を変える (同じ部品のまま、新しい props を受け取る) */
let mounted = false;
const render = (nextOpened: boolean, onClose: () => void) => {
  actSync(() => {
    setOpened(nextOpened);
    setOnCloseProp(() => onClose);
  });
  if (mounted) return;
  mounted = true;
  ({ unmount } = mount(() => <Probe opened={opened()} onClose={onCloseProp()} />));
};
const win = window as { CloseWatcher?: unknown };

beforeEach(() => {
  FakeCloseWatcher.instances = [];
  win.CloseWatcher = FakeCloseWatcher;
});
afterEach(() => {
  unmount();
  unmount = () => {};
  mounted = false;
  delete win.CloseWatcher;
});

describe("useCloseWatcher", () => {
  it("開いている間の戻る操作で onClose を呼ぶ (issue #122)", () => {
    const onClose = vi.fn();
    render(true, onClose);
    expect(FakeCloseWatcher.instances).toHaveLength(1);
    actSync(() => FakeCloseWatcher.instances[0].requestClose());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("閉じている間は作らず、閉じたら外す (次の戻る操作はルーターに任せる)", () => {
    const onClose = vi.fn();
    render(false, onClose);
    expect(FakeCloseWatcher.instances).toHaveLength(0);
    render(true, onClose);
    render(false, onClose);
    expect(FakeCloseWatcher.instances).toHaveLength(1);
    expect(FakeCloseWatcher.instances[0].destroyed).toBe(true);
    // 開き直すと新しく作る
    render(true, onClose);
    expect(FakeCloseWatcher.instances).toHaveLength(2);
    expect(FakeCloseWatcher.instances[1].destroyed).toBe(false);
  });

  it("開いたまま onClose が変わっても作り直さず、新しい onClose を呼ぶ", () => {
    const first = vi.fn();
    const second = vi.fn();
    render(true, first);
    render(true, second);
    expect(FakeCloseWatcher.instances).toHaveLength(1);
    actSync(() => FakeCloseWatcher.instances[0].requestClose());
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("アンマウントで外す", () => {
    render(true, vi.fn());
    unmount();
    unmount = () => {};
    expect(FakeCloseWatcher.instances[0].destroyed).toBe(true);
  });

  it("CloseWatcher の無いブラウザでは何もしない", () => {
    delete win.CloseWatcher;
    const onClose = vi.fn();
    expect(() => render(true, onClose)).not.toThrow();
    expect(onClose).not.toHaveBeenCalled();
  });
});
