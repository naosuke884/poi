import { type Accessor, createEffect, createMemo } from "solid-js";

// DOM の型を使わないのは、TypeScript の DOM 型にまだ CloseWatcher が無いため
interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy(): void;
}
type CloseWatcherConstructor = new () => CloseWatcherLike;

// 戻る操作を <dialog> に任せないのは、<dialog> が自分で戻る操作を受けるかがブラウザの版によるため (#122)
export function useCloseWatcher(opened: Accessor<boolean>, onClose: () => void) {
  // opened をそのまま effect の元にしないのは、開閉と関係ない値が変わっても作り直すと、
  // 戻る操作の履歴の扱いが変わるため
  const isOpen = createMemo(() => opened());
  createEffect(isOpen, (open) => {
    if (!open) return;
    const Ctor = (window as { CloseWatcher?: CloseWatcherConstructor }).CloseWatcher;
    if (!Ctor) return;
    let watcher: CloseWatcherLike;
    try {
      watcher = new Ctor();
    } catch {
      return;
    }
    watcher.onclose = () => onClose();
    return () => watcher.destroy();
  });
}
