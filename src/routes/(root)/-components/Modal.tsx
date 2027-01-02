import type { JSX } from "@solidjs/web";
import { createUniqueId, onSettled, Show } from "solid-js";

import { useCloseWatcher } from "../-lib/use-close-watcher";

import classes from "./Modal.module.css";

type ModalProps = {
  opened: boolean;
  // 開閉を切り替える関数を渡さないのは、Esc では <dialog> の close と CloseWatcher の両方から呼ばれることがあるため
  onClose: () => void;
  children: JSX.Element;
} & (
  | {
      title: string;
      "aria-label"?: never;
    }
  | {
      "aria-label": string;
      title?: never;
    }
);

export function Modal(props: ModalProps) {
  // Chromium では <dialog> も戻る操作で閉じるが、これを外さないのは、呼び出し側の onClose を確実に通すため
  useCloseWatcher(
    () => props.opened,
    () => props.onClose(),
  );
  return (
    <Show when={props.opened}>
      <OpenModal
        onClose={() => props.onClose()}
        title={props.title}
        aria-label={props["aria-label"]}
      >
        {props.children}
      </OpenModal>
    </Show>
  );
}

function OpenModal(props: {
  onClose: () => void;
  title: string | undefined;
  "aria-label": string | undefined;
  children: JSX.Element;
}) {
  let dialog!: HTMLDialogElement;
  const titleId = createUniqueId();
  const bodyId = createUniqueId();
  // close イベントだけで見分けないのは、こちらの close() の分も消えた後に届き、要素に直に付けた onClose が呼ばれるため
  let closingByProp = false;
  // click だけで背景か決めないのは、中身で押してから背景まで引きずった (文字の選択など) ときにも閉じるため
  let pressedBackdrop = false;

  onSettled(() => {
    const unlockScroll = lockScroll();
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    // 開いたまま DOM から外さないのは、開く前の要素にフォーカスが戻らないため
    return () => {
      closingByProp = true;
      dialog.close();
      unlockScroll();
    };
  });

  const isBackdrop = (event: MouseEvent) => {
    if (event.target !== dialog) return false;
    // target だけで決めないのは、背景 (::backdrop) だけでなくダイアログの余白やスクロールバーでも dialog 自身になるため
    const r = dialog.getBoundingClientRect();
    return (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    );
  };

  return (
    // キーの操作を付けないのは、キーボードでは Esc と × が背景のクリックと同じ役目を持つため
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      class={classes.dialog}
      aria-labelledby={props.title ? titleId : undefined}
      aria-label={props["aria-label"]}
      aria-describedby={bodyId}
      // open のときも onClose を呼ぶと、後から (非同期に) 届いた前の close の分で、開き直したものを閉じてしまう
      onClose={(event) => {
        if (closingByProp || event.currentTarget.open) return;
        props.onClose();
      }}
      onPointerDown={(event) => {
        pressedBackdrop = isBackdrop(event);
      }}
      onClick={(event) => {
        if (pressedBackdrop && isBackdrop(event)) props.onClose();
        pressedBackdrop = false;
      }}
    >
      <Show when={props.title}>
        {(title) => (
          // header 要素にしないのは、ページのヘッダーと並ぶ 2 つ目の banner ランドマークとみなされるため
          <div class={classes.header}>
            <h2 id={titleId} class={classes.title}>
              {title()}
            </h2>
            <button
              type="button"
              class={classes.close}
              aria-label="閉じる"
              onClick={() => props.onClose()}
            >
              <svg viewBox="0 0 15 15" fill="none" aria-hidden="true">
                <path
                  d="M11.7816 4.03157C12.0062 3.80702 12.0062 3.44295 11.7816 3.2184C11.5571 2.99385 11.193 2.99385 10.9685 3.2184L7.50005 6.68682L4.03164 3.2184C3.80708 2.99385 3.44301 2.99385 3.21846 3.2184C2.99391 3.44295 2.99391 3.80702 3.21846 4.03157L6.68688 7.49999L3.21846 10.9684C2.99391 11.193 2.99391 11.557 3.21846 11.7816C3.44301 12.0061 3.80708 12.0061 4.03164 11.7816L7.50005 8.31316L10.9685 11.7816C11.193 12.0061 11.5571 12.0061 11.7816 11.7816C12.0062 11.557 12.0062 11.193 11.7816 10.9684L8.31322 7.49999L11.7816 4.03157Z"
                  fill="currentColor"
                  fill-rule="evenodd"
                  clip-rule="evenodd"
                />
              </svg>
            </button>
          </div>
        )}
      </Show>
      <div id={bodyId} class={classes.body}>
        {props.children}
      </div>
    </dialog>
  );
}

/**
 * <dialog> に任せないのは、<dialog> は背後を操作できなくするだけで、ホイールやタッチのスクロールは後ろのページに届くため。
 * CSS の scrollbar-gutter: stable を常に付けないのは、スクロールバーの無い短いページでも幅を空けてしまい、
 * 開くたびに本文がずれるため
 */
function lockScroll() {
  const html = document.documentElement;
  const { overflow, scrollbarGutter } = html.style;
  if (window.innerWidth > html.clientWidth) html.style.scrollbarGutter = "stable";
  html.style.overflow = "hidden";
  return () => {
    html.style.overflow = overflow;
    html.style.scrollbarGutter = scrollbarGutter;
  };
}
