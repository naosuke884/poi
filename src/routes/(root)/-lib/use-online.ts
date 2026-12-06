import { type Accessor, createEffect } from "solid-js";

import { fromExternalStore } from "@/lib/external-store";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * navigator.onLine を online / offline イベントで追従する。
 * false は「確実にオフライン」、true は「オフラインとは分からない」程度の意味
 * (Wi-Fi に繋がっていてもインターネットに出られないケースは true のまま)。
 * 実際に通信できるかは fetch の失敗 (OfflineError) で判断する。
 */
export function useOnline(): Accessor<boolean> {
  return fromExternalStore(subscribe, () => navigator.onLine, true);
}

/**
 * オフライン → オンラインに戻った瞬間 (エッジ) にだけ callback を呼ぶ。
 * 最初の表示ではオンラインでも呼ばない (前の値が無い)
 */
export function useOnBackOnline(callback: () => void) {
  const online = useOnline();
  createEffect(online, (now, before) => {
    if (before === false && now) callback();
  });
}
