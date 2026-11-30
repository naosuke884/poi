import { useEffect, useId, useState } from "react";

import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { Button } from "@/components/Button";
import { startGoogleLogin } from "@/lib/auth-client";

import { Modal } from "../../Modal";

import classes from "./LoginModal.module.css";
import contentClasses from "./modal-content.module.css";

/**
 * ログインの前に利用規約とプライバシーポリシーへの同意を取るモーダル (ヘッダーの LoginButton から開く)。
 * 同意のチェックを入れるまで Google のログインボタンは押せない。
 *
 * 同意文をヘッダーのボタンの横に添えないのは、56px のヘッダーに収まらないため。
 * 規約へのリンクはフッターにもあるが、押す場所の近くで示さないと規約に同意したとは言いにくい (民法 548 条の 2)
 */
export function LoginModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  // Google へのリダイレクトが始まるまでの間、二度押しで OAuth を 2 回始めないようにする
  const [busy, setBusy] = useState(false);
  // 本体ではなくここに持つ: 開始中にダイアログを閉じられると本体ごと消え、開始に失敗したことを知らせる先が無くなる。
  // 閉じていたら左下の通知で知らせる。開始中は閉じさせない案は採らない (Esc はブラウザが閉じてしまい、止められない)
  const [error, setError] = useState<string | null>(null);
  // Google の同意画面からブラウザバックで戻ると、bfcache がページを busy=true のまま
  // 復元してボタンが押せなくなるので、復元されたときは戻す
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  // 開き直したときは前のエラーを出さない
  useEffect(() => {
    if (opened) setError(null);
  }, [opened]);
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
      <Modal opened={opened} onClose={onClose} title="ログイン">
        <LoginModalBody busy={busy} error={error} onLogin={() => void login()} />
      </Modal>
      {/* 開いている間はダイアログの中に出す (左下の通知はダイアログの背景に隠れる) */}
      {!opened && error && (
        <BottomLeftNotice
          color="red"
          role="alert"
          closeLabel="エラーを閉じる"
          onClose={() => setError(null)}
        >
          {error}
        </BottomLeftNotice>
      )}
    </>
  );
}

/** Modal は閉じている間これを描かないので、開くたびに同意のチェックは外れた状態に戻る */
function LoginModalBody({
  busy,
  error,
  onLogin,
}: {
  busy: boolean;
  error: string | null;
  onLogin: () => void;
}) {
  const checkboxId = useId();
  const [agreed, setAgreed] = useState(false);
  return (
    <div className={contentClasses.stack}>
      <p className={contentClasses.text}>
        poi を使うには、
        {/* 同じタブで開くとモーダルが閉じて、読んだ後にまた開き直すことになるので、別のタブで開く */}
        <a href="/terms" target="_blank" rel="noopener noreferrer" className={classes.link}>
          利用規約
        </a>
        と
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className={classes.link}>
          プライバシーポリシー
        </a>
        への同意が必要です。
      </p>
      <div className={classes.consent}>
        {/* 開いたときはここにフォーカスを置く (既定だと見出しの × に乗る) */}
        <input
          id={checkboxId}
          type="checkbox"
          className={classes.checkbox}
          checked={agreed}
          disabled={busy}
          onChange={(e) => setAgreed(e.currentTarget.checked)}
          data-autofocus
        />
        <label htmlFor={checkboxId} className={contentClasses.text}>
          利用規約とプライバシーポリシーに同意する
        </label>
      </div>
      {error && (
        <p role="alert" className={contentClasses.error}>
          {error}
        </p>
      )}
      <div className={contentClasses.actions}>
        <Button disabled={!agreed} loading={busy} onClick={onLogin}>
          Google でログイン
        </Button>
      </div>
    </div>
  );
}
