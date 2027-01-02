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

export function useOnline(): Accessor<boolean> {
  return fromExternalStore(subscribe, () => navigator.onLine, true);
}

/**
 * useOnline の値を effect で見て呼ぶ形にしないのは、callback は呼ぶ側の値 (セッションの失敗など) を読むので、
 * effect の後半で呼ぶと、その読み取りが追従されないまま (Solid が警告する) になるため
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
