import { type PlaywrightLiveSurface, surfaceOf, web } from "@e2e-dev/web";

/**
 * e2e.config.ts / e2e.production.config.ts の target のエンジン。
 * openCdpSession の surfaceOf は、target が動かしている handle そのものを渡さないと使えないので、設定とテストで同じものを import する
 */
export const engine = web({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });

// @e2e-dev/web が使う playwright-core の型。プロジェクトの playwright-core (verifying-in-app 用) とは版が違うので、そちらからは import しない
type CdpSession = Awaited<
  ReturnType<ReturnType<PlaywrightLiveSurface["context"]>["newCDPSession"]>
>;

/**
 * 今のテストのページに CDP でつなぐ。ページを開いた後 (app.open か browser.goto の後) にしか呼べない。
 * e2e の browser fixture には、タッチの端末のふり (Playwright の hasTouch / isMobile) も、疑似クラスの強制も無いので、
 * 下の Playwright の page から CDP を使う。e2e の docs は surfaceOf を自前の executor 用としていて、テストから使うことを想定していない
 * (e2e の記録や報告に残らない) ので、使う所をここだけにまとめる
 */
export async function openCdpSession(): Promise<CdpSession> {
  const live = surfaceOf(engine);
  if (!live) throw new Error("web() のエンジンではない");
  return live.context().newCDPSession(live.page());
}
