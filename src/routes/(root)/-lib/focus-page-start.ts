export function focusPageStart(main: HTMLElement) {
  const heading = main.querySelector<HTMLElement>("h1");
  // スクロールさせないのは、スクロール位置はルーターの復元 (板は Board 自身) に任せるため
  heading?.focus({ preventScroll: true });
  if (heading && document.activeElement === heading) return;
  main.focus({ preventScroll: true });
}
