import type { Accessor } from "solid-js";

import { fromExternalStore } from "./external-store";

const hasMatchMedia = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function";

// 描いた後に読み直す形にしないのは、違う値の表示が一度出てしまうため
export function useMediaQuery(query: string, serverValue = false): Accessor<boolean> {
  return fromExternalStore(
    (onChange) => {
      if (!hasMatchMedia()) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => (hasMatchMedia() ? window.matchMedia(query).matches : serverValue),
    serverValue,
  );
}
