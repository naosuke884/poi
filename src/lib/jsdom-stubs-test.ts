// jsdom で動かないもののうち、ルーターが移動のたびに呼ぶものを何もしない関数で埋める (埋めないと
// "Not implemented" がテストの出力に混ざる)。node 環境のテストでも読み込まれるので window が無ければ何もしない。
// scrollTo は jsdom にあるが、呼ぶと "Not implemented" を出すだけなので上書きする
if (typeof window !== "undefined") {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView ??= () => {};
}
