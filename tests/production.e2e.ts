import { type Browser, describe, test } from "@e2e-dev/web";
import type { App } from "e2e";
import { expect } from "e2e";

import { boardTest } from "./board-api";

// 本番ビルドを vp preview (本物の Worker とローカル D1) で動かして見る (e2e.production.config.ts、npm run test:production)。
// 単体テストは API を偽物にしているので、画面で書いたものが Worker を通って D1 に残るかはここでしか確かめられない。
// e2e の型にはブラウザの DOM が無いので、ページ内で動かす処理は文字列で渡す

// public/_headers の CSP (HAY-36)。ここが変わったらテストも合わせて直す
const CSP =
  "script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

/**
 * ページで起きた CSP 違反を集める。違反した読み込みや実行はブラウザが止めるだけで、画面は黙って壊れるので、
 * 何も描かれないことを見るより違反そのものを見る。ページを開く前に呼ぶ
 */
async function collectCspViolations(browser: Browser) {
  await browser.addInitScript(`
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__cspViolations.push(e.violatedDirective + " " + e.blockedURI);
    });
  `);
  return () => browser.evaluate<string[]>("window.__cspViolations");
}

/** path を開き、その HTML の応答に付いていた CSP を返す (e2e の app.open は応答を返さないので、開く前から待つ) */
async function openAndReadCsp(app: App, browser: Browser, path: string) {
  const url = new URL(path, app.baseUrl).href;
  const response = browser.waitForResponse((r) => r.url === url);
  await app.open(path);
  return (await response).headers["content-security-policy"];
}

describe("本番ビルド", { tags: ["production"] }, () => {
  // ビルド時に HTML にするページ
  for (const path of ["/", "/docs/guide", "/terms", "/privacy", "/no-such-page"]) {
    test(`${path} は CSP を強制した本番ビルドで違反なく表示される`, async ({ app, browser }) => {
      const violations = await collectCspViolations(browser);
      const csp = await openAndReadCsp(app, browser, path);
      // ヘッダーが付かなくなると、違反が無いことを確かめても意味が無くなる
      expect(csp).toBe(CSP);
      await expect(browser.locator("h1").first()).toBeVisible();
      expect(await violations()).toEqual([]);
    });
  }

  // Android の Chrome はホーム画面のアプリの下端のナビゲーションバーをマニフェストの theme_color で塗る。
  // マニフェストにはダーク用の色を書けないので、色を書くとダークモードでもその色のままになる (vite.config.ts)
  test("マニフェストは theme_color を持たない (Android のナビゲーションバーを OS の配色に任せる)", async ({
    request,
  }) => {
    const manifest = await (
      await request.get("/manifest.webmanifest")
    ).json<Record<string, unknown>>();
    expect(manifest.name).toBe("poi");
    expect(manifest).not.toHaveProperty("theme_color");
  });

  describe("ログイン済み", { session: "persistence" }, () => {
    boardTest(
      "板に書いた内容は保存され、読み込み直しても残っている (CSP の違反も無い)",
      async ({ api, app, browser, screen }) => {
        // 前の実行の内容に左右されないよう、板を空にしておく
        await api.replace([]);

        const violations = await collectCspViolations(browser);
        expect(await openAndReadCsp(app, browser, "/board")).toBe(CSP);
        await screen.getByRole("button", "セクションを追加").tap();

        // 前の実行の内容と取り違えないよう、毎回違う文にする
        const text = `保存を確かめるメモ ${Date.now()}`;
        const saved = browser.waitForResponse({ method: "PUT", url: "**/api/board" });
        // keyboard.type は CodeMirror の入力補助を通って文字が変わることがあるので、そのまま入れる
        await screen.getByRole("textbox", "セクション 1").fill(text);
        expect((await saved).status).toBe(200);
        await expect(screen.getByText("保存済み", { exact: true }).first()).toBeAttached();

        // 画面の外からも D1 に入ったことを確かめる
        expect(await api.contents()).toEqual([text]);

        // 集めた違反は読み込み直すと消えるので、その前にも見る
        expect(await violations()).toEqual([]);
        await browser.reload();
        await expect(screen.getByText(text)).toBeVisible();
        expect(await violations()).toEqual([]);
      },
    );
  });
});
