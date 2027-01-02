import { createEffect, createSignal, onSettled, Show } from "solid-js";

import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { LoginAgreementForm } from "@/components/LoginAgreementForm";
import { startGoogleLogin } from "@/lib/auth-client";

import { Modal } from "../../Modal";

// 同意文をヘッダーのボタンの横に添えないのは、56px のヘッダーに収まらないため
export function LoginModal(props: { opened: boolean; onClose: () => void }) {
  const [busy, setBusy] = createSignal(false);
  // LoginAgreementForm に持たせないのは、開始中にダイアログを閉じられると本体ごと消え、失敗を知らせる先が無くなるため。
  // 開始中は閉じさせない案を採らないのは、Esc ではブラウザが閉じてしまい、止められないため
  const [error, setError] = createSignal<string | null>(null);
  onSettled(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  });
  createEffect(
    () => props.opened,
    (opened) => {
      if (opened) setError(null);
    },
  );
  const login = async () => {
    setBusy(true);
    setError(null);
    try {
      await startGoogleLogin();
    } catch {
      setError("ログインを開始できませんでした。接続を確認してもう一度お試しください");
      setBusy(false);
    }
  };
  return (
    <>
      <Modal opened={props.opened} onClose={props.onClose} title="ログイン">
        <LoginAgreementForm busy={busy()} error={error()} onLogin={() => void login()} />
      </Modal>
      {/* 開いている間に左下の通知で出さないのは、ダイアログの背景に隠れるため */}
      <Show when={!props.opened && error()}>
        {(message) => (
          <BottomLeftNotice
            color="red"
            role="alert"
            closeLabel="エラーを閉じる"
            onClose={() => setError(null)}
          >
            {message()}
          </BottomLeftNotice>
        )}
      </Show>
    </>
  );
}
