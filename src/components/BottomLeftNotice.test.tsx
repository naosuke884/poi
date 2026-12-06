// @vitest-environment jsdom
import type { JSX } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { BottomLeftNotice } from "./BottomLeftNotice";

let unmount: () => void;

afterEach(() => {
  unmount();
});

// Affix は body へのポータルに描かれる
const render = async (ui: () => JSX.Element) => {
  ({ unmount } = mount(ui));
  await act();
};

const closeLabels = () =>
  [...document.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));

describe("BottomLeftNotice", () => {
  it("既定は割り込まない role=status で、エラーは role=alert を指定できる (issue #124)", async () => {
    await render(() => (
      <>
        <BottomLeftNotice title="更新があります" onClose={() => {}} />
        <BottomLeftNotice color="red" role="alert" closeLabel="エラーを閉じる" onClose={() => {}}>
          失敗しました
        </BottomLeftNotice>
      </>
    ));
    const roles = [...document.querySelectorAll('[role="status"], [role="alert"]')].map((el) => [
      el.getAttribute("role"),
      el.textContent,
    ]);
    expect(roles).toEqual([
      ["status", "更新があります"],
      ["alert", "失敗しました"],
    ]);
  });

  it("閉じるボタンの名前でどの通知か区別できる (issue #124)", async () => {
    await render(() => (
      <>
        <BottomLeftNotice title="セクションを削除しました" onClose={() => {}} />
        <BottomLeftNotice raised title="更新があります" onClose={() => {}} />
        <BottomLeftNotice closeLabel="エラーを閉じる" onClose={() => {}}>
          失敗しました
        </BottomLeftNotice>
        <BottomLeftNotice onClose={() => {}}>本文だけ</BottomLeftNotice>
      </>
    ));
    expect(closeLabels()).toEqual([
      "「セクションを削除しました」を閉じる",
      "「更新があります」を閉じる",
      "エラーを閉じる",
      "通知を閉じる",
    ]);
  });
});
