// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { installDialogPolyfill } from "../../dialog-test";

const startGoogleLogin = vi.fn<() => Promise<void>>(async () => {});
vi.mock("@/lib/auth-client", () => ({ startGoogleLogin: () => startGoogleLogin() }));

const { LoginButton } = await import("./LoginButton");

let root: Root;
let container: HTMLDivElement;

beforeAll(() => {
  installDialogPolyfill();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<LoginButton />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  startGoogleLogin.mockReset();
});

const buttonNamed = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
const headerButton = () => buttonNamed("Google でログインして始める");
const googleButton = () => buttonNamed("Google でログイン");
const consent = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const dialog = () => container.querySelector("dialog");

async function openModal() {
  await act(async () => headerButton().click());
}
async function agree() {
  await act(async () => consent().click());
}

describe("LoginButton", () => {
  it("押すと、すぐにはログインを始めず、規約への同意を求めるダイアログを開く", async () => {
    await openModal();
    expect(dialog()?.open).toBe(true);
    expect(dialog()!.textContent).toContain("利用規約とプライバシーポリシーに同意する");
    expect(startGoogleLogin).not.toHaveBeenCalled();
  });

  it("ダイアログには利用規約とプライバシーポリシーへのリンクがある", async () => {
    await openModal();
    const hrefs = [...dialog()!.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/terms", "/privacy"]);
  });

  it("規約とポリシーのリンクは別のタブで開き、そのことを読み上げでも伝える", async () => {
    await openModal();
    const links = [...dialog()!.querySelectorAll("a")];
    expect(links).toHaveLength(2);
    for (const a of links) {
      expect(a.target).toBe("_blank");
      expect(a.textContent).toContain("新しいタブで開く");
    }
  });

  it("同意にチェックを入れるまで、Google でログインのボタンは押せない", async () => {
    await openModal();
    expect(consent().checked).toBe(false);
    expect(googleButton().disabled).toBe(true);
    await agree();
    expect(googleButton().disabled).toBe(false);
    await agree();
    expect(googleButton().disabled).toBe(true);
  });

  it("同意してから押すと Google のログインを始める", async () => {
    startGoogleLogin.mockResolvedValue();
    await openModal();
    await agree();
    await act(async () => googleButton().click());
    expect(startGoogleLogin).toHaveBeenCalledTimes(1);
  });

  it("ログインを始められなかったら、エラーを知らせてもう一度押せるようにする", async () => {
    startGoogleLogin.mockRejectedValue(new Error("offline"));
    await openModal();
    await agree();
    await act(async () => googleButton().click());
    expect(document.querySelector('[role="alert"]')!.textContent).toContain(
      "ログインを開始できませんでした。接続を確認してもう一度お試しください",
    );
    expect(googleButton().disabled).toBe(false);
  });

  it("ログインを始めている間にダイアログを閉じても、始められなかったことを知らせる", async () => {
    let reject!: (e: Error) => void;
    startGoogleLogin.mockReturnValue(new Promise((_, r) => (reject = r)));
    await openModal();
    await agree();
    await act(async () => googleButton().click());
    await act(async () =>
      dialog()!.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click(),
    );
    await act(async () => reject(new Error("offline")));
    expect(dialog()).toBeNull();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain(
      "ログインを開始できませんでした",
    );
  });

  it("閉じて開き直すと、同意のチェックは外れている", async () => {
    await openModal();
    await agree();
    await act(async () =>
      dialog()!.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click(),
    );
    expect(dialog()).toBeNull();
    await openModal();
    expect(consent().checked).toBe(false);
    expect(googleButton().disabled).toBe(true);
  });
});
