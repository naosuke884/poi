// @vitest-environment jsdom
import { useBeforeLeave } from "@solidjs/router";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { act, createTestRouter, mount } from "@/lib/render-test";

import { SkipLink } from "./SkipLink";

let unmount = () => {};
afterEach(() => {
  unmount();
  unmount = () => {};
});

describe("SkipLink", () => {
  it("押すと本文へフォーカスを移し、ページは移らず移る前の確認も出さない", async () => {
    // 相対の href はメモリ上の履歴ではなく document.baseURI から解決されるので、テストのパスは / にそろえる
    const { WithRouter, path } = createTestRouter("/");
    const leaving: string[] = [];
    // 保存していない変更があるときに移る前の確認を出す板 (use-board-autosave) の代わり
    function LeaveGuard() {
      useBeforeLeave((e) => {
        leaving.push(String(e.to));
      });
      return null;
    }
    ({ unmount } = mount(() => (
      <WithRouter>
        <LeaveGuard />
        <SkipLink />
        <main id="main" tabindex={-1}>
          本文
        </main>
      </WithRouter>
    )));
    await act();

    const link = [...document.querySelectorAll("a")].find((a) => a.textContent === "本文へ移動");
    await act(() => link?.click());

    expect(leaving).toEqual([]);
    expect(path()).toBe("/");
    expect(document.activeElement?.id).toBe("main");
  });

  it("今のページを指すリンクとしては読み上げさせない", async () => {
    const { WithRouter } = createTestRouter("/");
    ({ unmount } = mount(() => (
      <WithRouter>
        <SkipLink />
      </WithRouter>
    )));
    await act();

    const link = [...document.querySelectorAll("a")].find((a) => a.textContent === "本文へ移動");
    expect(link?.getAttribute("aria-current")).not.toBe("page");
  });
});
