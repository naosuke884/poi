// jsdom のままにしないのは、ルーターが移動のたびに呼び、"Not implemented" がテストの出力に混ざるため
// (scrollTo は jsdom にあるが、呼ぶとそれを出すだけ)
if (typeof window !== "undefined") {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView ??= () => {};
}
