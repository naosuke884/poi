// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vite-plus/test";

import { fromExternalStore } from "./external-store";
import { actSync, mount } from "./render-test";

/** 外から値を書き換えて知らせられる、購読できる値 */
function createStore(initial: number) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    listeners,
    subscribe: (onChange: () => void) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    get: () => value,
    set: (next: number) => {
      value = next;
      for (const l of listeners) l();
    },
  };
}

let unmount = () => {};
afterEach(() => unmount());

describe("fromExternalStore", () => {
  it("描いた時点の値を見せ、外で値が変わると表示も変わる", () => {
    const store = createStore(1);
    let container: HTMLElement;
    ({ container, unmount } = mount(() => {
      const value = fromExternalStore(store.subscribe, store.get, 0);
      return <p>{value()}</p>;
    }));
    expect(container.textContent).toBe("1");

    actSync(() => store.set(2));
    expect(container.textContent).toBe("2");
  });

  it("描き始めてから購読するまでの間に変わった値も拾う", () => {
    const store = createStore(1);
    let container: HTMLElement;
    ({ container, unmount } = mount(() => {
      const value = fromExternalStore(store.subscribe, store.get, 0);
      // 購読はまだ始まっていない (描き終わってから始める)
      store.set(5);
      return <p>{value()}</p>;
    }));
    expect(container.textContent).toBe("5");
  });

  it("消えたら購読をやめる", () => {
    const store = createStore(1);
    ({ unmount } = mount(() => {
      const value = fromExternalStore(store.subscribe, store.get, 0);
      return <p>{value()}</p>;
    }));
    expect(store.listeners.size).toBe(1);

    unmount();
    unmount = () => {};
    expect(store.listeners.size).toBe(0);
  });
});
