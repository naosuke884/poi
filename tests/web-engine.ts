import { type PlaywrightLiveSurface, surfaceOf, web } from "@e2e-dev/web";

/**
 * 設定ごとに作らないのは、openCdpSession の surfaceOf が、target が動かしている handle そのものを渡さないと使えないため
 */
export const engine = web({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });

// @e2e-dev/web が使う playwright-core の型。プロジェクトの playwright-core (verifying-in-app 用) とは版が違うので、そちらからは import しない
type CdpSession = Awaited<
  ReturnType<ReturnType<PlaywrightLiveSurface["context"]>["newCDPSession"]>
>;

/**
 * e2e の browser fixture には、タッチの端末のふり (Playwright の hasTouch / isMobile) も、疑似クラスの強制も無いので、
 * Playwright の page から CDP を使う。e2e の docs は surfaceOf をテストから使うことを想定していない
 * (e2e の記録や報告に残らない) ので、使う所をここだけにまとめる
 */
export async function openCdpSession(): Promise<CdpSession> {
  const live = surfaceOf(engine);
  if (!live) throw new Error("web() のエンジンではない");
  return live.context().newCDPSession(live.page());
}
