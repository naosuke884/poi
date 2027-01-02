import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";

// jsdom で見ないのは getAnimations が無いため。
// role で引かないのは、図が aria-hidden の飾りだから

/** @e2e-dev/web が fixture の型を export しないので、使う所だけを書く */
type Page = { evaluate(expression: string): Promise<unknown> };

const frame = (id: string) =>
  `document.querySelector('section[aria-labelledby="${id}"] > [aria-hidden="true"]')`;

/** 式を関数でなく文字列で渡すのは、テストの tsconfig が DOM の型を読まないため */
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
