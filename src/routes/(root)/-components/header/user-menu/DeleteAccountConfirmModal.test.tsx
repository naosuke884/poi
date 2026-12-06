// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { installDialogPolyfill } from "../../dialog-test";
import { DeleteAccountConfirmModal } from "./DeleteAccountConfirmModal";

let unmount: () => void;
const onClose = vi.fn();
const onConfirm = vi.fn();

beforeAll(() => {
  installDialogPolyfill();
});

beforeEach(async () => {
  vi.clearAllMocks();
  ({ unmount } = mount(() => (
    <DeleteAccountConfirmModal opened onClose={onClose} onConfirm={onConfirm} />
  )));
  await act();
});

afterEach(() => {
  unmount();
});

const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === name);

describe("DeleteAccountConfirmModal", () => {
  it("見出しが無くてもダイアログに名前がある (issue #123)", () => {
    const dialog = document.querySelector("dialog[open]");
    expect(dialog?.getAttribute("aria-label")).toBe("アカウント削除の確認");
    // 見た目は見出し無しのまま
    expect(dialog?.querySelector("h2")).toBeNull();
    // 本文は説明として読み上げられる
    const describedBy = dialog?.getAttribute("aria-describedby");
    expect(describedBy && document.getElementById(describedBy)?.textContent).toMatch(
      /アカウントを削除しますか/,
    );
  });

  it("開いたときのフォーカスは「削除する」ではなくキャンセルに置く", () => {
    expect(document.activeElement).toBe(button("キャンセル"));
  });

  it("「削除する」で閉じてから削除を呼び、キャンセルは閉じるだけ", async () => {
    await act(async () => button("キャンセル")?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    await act(async () => button("削除する")?.click());
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
