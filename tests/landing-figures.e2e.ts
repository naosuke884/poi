import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";

// ランディングの特徴の図の再生し直し。jsdom には getAnimations が無いので、実際のブラウザで動きの状態を見る。
// 図は aria-hidden の飾りで、role で引けないので、節の中の図を CSS セレクターで引く

/** テストの browser fixture のうち使う所 (@e2e-dev/web は fixture の型を export しない) */
type Page = { evaluate(expression: string): Promise<unknown> };

const frame = (id: string) =>
  `document.querySelector('section[aria-labelledby="${id}"] > [aria-hidden="true"]')`;

/** 図の中のアニメーションの playState (式は文字列で渡す: テストの tsconfig は DOM の型を読まない) */
const playStates = async (browser: Page, id: string) =>
  (await browser.evaluate(
    `${frame(id)}.getAnimations({ subtree: true }).map((a) => a.playState).join(",")`,
  )) as string;

const allFinished = async (browser: Page, id: string) =>
  (await playStates(browser, id)).split(",").every((state) => state === "finished");

const cursor = async (browser: Page, id: string) =>
  (await browser.evaluate(`getComputedStyle(${frame(id)}).cursor`)) as string;

describe("ランディングの特徴の図", () => {
  beforeEach(async ({ app, browser, screen }) => {
    await browser.setViewport({ width: 1280, height: 720 });
    await app.open("/");
    await screen.getByRole("heading", "ワンクリックで消せる").waitFor();
  });

  test("動き終わった図を押すと、最初から動き直す", async ({ browser }) => {
    await browser.evaluate(`${frame("feature-delete")}.scrollIntoView({ block: "center" })`);
    await expect.poll(() => allFinished(browser, "feature-delete"), { timeout: 10_000 }).toBe(true);
    const rect = (await browser.evaluate(
      `(() => { const r = ${frame("feature-delete")}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
    )) as { x: number; y: number };
    await browser.mouse.move(rect.x, rect.y);
    await browser.mouse.down();
    await browser.mouse.up();

    await expect.poll(() => playStates(browser, "feature-delete")).toContain("running");
    await expect.poll(() => allFinished(browser, "feature-delete"), { timeout: 10_000 }).toBe(true);
  });

  test("動いた図には押せる印を出し、順番が来ていない図には出さない", async ({ browser }) => {
    await browser.evaluate(`${frame("feature-delete")}.scrollIntoView({ block: "center" })`);

    await expect.poll(() => cursor(browser, "feature-delete")).toBe("pointer");
    await expect.poll(() => cursor(browser, "feature-devices")).toBe("auto");
  });
});
