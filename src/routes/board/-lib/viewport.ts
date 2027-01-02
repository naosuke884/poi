// 下端に固定する要素を bottom: 0 のままにしないのは、iOS Safari も Chrome もキーボードが開いたときに
// layout viewport を縮めず (visual viewport だけ縮む)、position: fixed の要素がキーボードの裏に残るため
export function viewportInsets(): { top: number; bottom: number } {
  const vv = window.visualViewport;
  if (!vv) return { top: 0, bottom: 0 };
  const top = Math.max(0, vv.offsetTop);
  return { top, bottom: Math.max(0, window.innerHeight - vv.height - top) };
}
