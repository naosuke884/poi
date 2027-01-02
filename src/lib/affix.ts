// 広い画面で画面の隅に置かないのは、板から離れすぎるため。
// 幅を vw で取らないのは、vw はスクロールバーの幅を含むので、スクロールバーが幅を取る環境
// (Windows / Linux) では板の端から半分 (約 7px) ずれるため (issue #131)
export const affixInset = (side: "left" | "right") =>
  `max(calc(16px + env(safe-area-inset-${side})), calc((100% - 60rem) / 2 + 16px))`;
