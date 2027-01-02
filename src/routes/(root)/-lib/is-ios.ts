/**
 * UA だけで決めないのは、iPadOS の Safari は既定で Mac と同じ UA を名乗るため。
 * state に持って effect で読み直す形にしないのは、描画のたびに読めば足りるため
 */
export function isIos(
  userAgent: string = navigator.userAgent,
  touch: boolean = typeof document !== "undefined" && "ontouchend" in document,
): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh|MacIntel|MacPPC|Mac68K/i.test(userAgent) && touch;
}
