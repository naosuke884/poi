// @vitest-environment jsdom
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { act, actSync, mount } from "@/lib/render-test";

import type { Tag } from "../../-lib/data/tags";
import type { TagFilter } from "../../-lib/tag-filter";
import { TagFilterBar } from "./TagFilterBar";

const tag = (id: string, name: string) => ({ id, name, icon: "other" }) as Tag;
const A = tag("a", "家");
const B = tag("b", "仕事");
const C = tag("c", "買い物");

// 描いたままのバーに渡す並びと絞り込み (書き換えると、同じバーが描き直される)
const [tags, setTags] = createSignal<Tag[]>([]);
const [filter, setFilter] = createSignal<TagFilter>({ kind: "all" });
let container: HTMLElement;
let unmount = () => {};

afterEach(() => unmount());

const render = async (initial: Tag[], initialFilter: TagFilter) => {
  actSync(() => {
    setTags(initial);
    setFilter(initialFilter);
  });
  ({ container, unmount } = mount(() => (
    <TagFilterBar
      tags={tags()}
      untagged
      filter={filter()}
      onChange={setFilter}
      onCopy={() => Promise.resolve()}
      canCopy
    />
  )));
  await act();
};

const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;

describe("TagFilterBar", () => {
  it("選んでいるボタンだけが押してある状態になる", async () => {
    await render([A, B], { kind: "all" });
    expect(button("すべて").getAttribute("aria-pressed")).toBe("true");
    expect(button("家").getAttribute("aria-pressed")).toBe("false");

    await act(() => button("家").click());
    expect(button("すべて").getAttribute("aria-pressed")).toBe("false");
    expect(button("家").getAttribute("aria-pressed")).toBe("true");
  });

  it("並びが変わってボタンが動いても、そこにあったフォーカスは残る", async () => {
    await render([A, B, C], { kind: "tag", tagId: "c" });
    const pressed = button("買い物");
    pressed.focus();
    await act(() => setTags([C, A, B]));
    expect(button("買い物")).toBe(pressed);
    expect(document.activeElement).toBe(pressed);
  });
});
