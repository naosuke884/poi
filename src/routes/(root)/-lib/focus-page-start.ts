/**
 * 移った先のページの h1 (無ければ本文 #main) にフォーカスを移す。
 * h1 は tabindex={-1} を付けておく (付いていないとフォーカスできず #main に移る)
 */
export function focusPageStart(main: HTMLElement) {
  const heading = main.querySelector<HTMLElement>("h1");
  // スクロール位置はルーターの復元 (板は Board 自身) に任せる
  heading?.focus({ preventScroll: true });
  if (heading && document.activeElement === heading) return;
  main.focus({ preventScroll: true });
}
