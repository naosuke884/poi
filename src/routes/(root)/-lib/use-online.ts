import { type Accessor, onSettled } from "solid-js";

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
 * 最初の表示ではオンラインでも呼ばない (前の値が無い)。
 * useOnline の値を effect で見て呼ぶ形にはしない: callback は呼ぶ側の値 (セッションの失敗など) を読むので、
 * effect の後半で呼ぶと、その読み取りが追従されないまま (Solid が警告する) になる。イベントのハンドラから呼ぶ
 */
export function useOnBackOnline(callback: () => void) {
  onSettled(() => {
    let wasOffline = !navigator.onLine;
    return subscribe(() => {
      const online = navigator.onLine;
      if (online && wasOffline) callback();
      wasOffline = !online;
    });
  });
}
