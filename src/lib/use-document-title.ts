import { type Accessor, createEffect } from "solid-js";

import { documentTitle } from "./document-title";

// props から作る名前を値で渡さないのは、最初の名前のまま変わらないため
export function useDocumentTitle(page?: string | Accessor<string | undefined>) {
  useTitle(() => documentTitle(typeof page === "function" ? page() : page));
}

export function useTitle(title: string | Accessor<string>) {
  createEffect(
    () => (typeof title === "function" ? title() : title),
    (next) => {
      document.title = next;
    },
  );
}
