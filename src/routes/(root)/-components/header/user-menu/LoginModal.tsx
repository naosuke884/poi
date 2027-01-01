import { createEffect, createSignal, onSettled, Show } from "solid-js";

import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { LoginAgreementForm } from "@/components/LoginAgreementForm";
import { startGoogleLogin } from "@/lib/auth-client";

import { Modal } from "../../Modal";

/**
 * ログインの前に利用規約とプライバシーポリシーへの同意を取るモーダル (ヘッダーの LoginButton から開く)。
 * 同意文をヘッダーのボタンの横に添えないのは、56px のヘッダーに収まらないため。
 * Modal は閉じている間中身を描かないので、開くたびに同意のチェックは外れた状態に戻る
 */
export function LoginModal(props: { opened: boolean; onClose: () => void }) {
  // Google へのリダイレクトが始まるまでの間、二度押しで OAuth を 2 回始めないようにする
  const [busy, setBusy] = createSignal(false);
  // 本体ではなくここに持つ: 開始中にダイアログを閉じられると本体ごと消え、開始に失敗したことを知らせる先が無くなる。
  // 閉じていたら左下の通知で知らせる。開始中は閉じさせない案は採らない (Esc はブラウザが閉じてしまい、止められない)
  const [error, setError] = createSignal<string | null>(null);
  // Google の同意画面からブラウザバックで戻ると、bfcache がページを busy=true のまま
  // 復元してボタンが押せなくなるので、復元されたときは戻す
  onSettled(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  });
  // 開き直したときは前のエラーを出さない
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
      // 成功すると Google へ遷移するので busy は戻さない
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
      {/* 開いている間はダイアログの中に出す (左下の通知はダイアログの背景に隠れる) */}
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
