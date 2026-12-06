import { type Accessor, createEffect } from "solid-js";

import { documentTitle } from "./document-title";

/**
 * 表示中のページに合わせて document.title を変える (#121)。
 * index.html の <title> は最初の表示用で、SPA の遷移では変わらないので、ルートが描画するページごとに呼ぶ
 * (呼ばないページがあると前のページのタイトルが残る)。
 * props から作る名前は関数で渡す (値で渡すと、最初の名前のまま変わらない)
 */
export function useDocumentTitle(page?: string | Accessor<string | undefined>) {
  useTitle(() => documentTitle(typeof page === "function" ? page() : page));
}

/** ページ名を付けず、title をそのまま文書のタイトルにする (板) */
export function useTitle(title: string | Accessor<string>) {
  createEffect(
    () => (typeof title === "function" ? title() : title),
    (next) => {
      document.title = next;
    },
  );
}
