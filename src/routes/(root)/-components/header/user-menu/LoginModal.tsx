import { type ReactNode, useEffect, useState } from "react";

import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { Button } from "@/components/Button";
import { Svg } from "@/components/TablerIcon";
import { VisuallyHidden } from "@/components/VisuallyHidden";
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
  const [agreed, setAgreed] = useState(false);
  return (
    <div className={contentClasses.stack}>
      {/* 同意する文書と同意のチェックを 1 つの枠に入れ、何に同意するのかを枠の形で見せる */}
      <div className={classes.agreement}>
        <ul className={classes.documents}>
          <li>
            <DocumentLink href="/terms" icon={<TermsIcon />}>
              利用規約
            </DocumentLink>
          </li>
          <li>
            <DocumentLink href="/privacy" icon={<PrivacyIcon />}>
              プライバシーポリシー
            </DocumentLink>
          </li>
        </ul>
        {/* 行のどこを押してもチェックが切り替わるよう、行ごとラベルにする */}
        <label className={classes.consent}>
          {/* 開いたときはここにフォーカスを置く (既定だと見出しの × に乗る) */}
          <input
            type="checkbox"
            className={classes.checkbox}
            checked={agreed}
            disabled={busy}
            onChange={(e) => setAgreed(e.currentTarget.checked)}
            data-autofocus
          />
          利用規約とプライバシーポリシーに同意する
        </label>
      </div>
      {error && (
        <p role="alert" className={contentClasses.error}>
          {error}
        </p>
      )}
      <Button size="md" fullWidth disabled={!agreed} loading={busy} onClick={onLogin}>
        Google でログイン
      </Button>
    </div>
  );
}

/** 同意する文書へのリンク。行全体を押せる */
function DocumentLink({
  href,
  icon,
  children,
}: {
  href: string;
  icon: ReactNode;
  children: string;
}) {
  return (
    // 同じタブで開くとモーダルが閉じて、読んだ後にまた開き直すことになるので、別のタブで開く
    <a href={href} target="_blank" rel="noopener noreferrer" className={classes.document}>
      <span className={classes.documentIcon}>{icon}</span>
      <span className={classes.documentName}>{children}</span>
      <VisuallyHidden>（新しいタブで開く）</VisuallyHidden>
      <span className={classes.opensInNewTab}>
        <Svg size={16}>
          <path d="M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6" />
          <path d="M11 13l9 -9" />
          <path d="M15 4h5v5" />
        </Svg>
      </span>
    </a>
  );
}

/** 文書 (Tabler の file-text) */
function TermsIcon() {
  return (
    <Svg size={20}>
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z" />
      <path d="M9 9l1 0" />
      <path d="M9 13l6 0" />
      <path d="M9 17l6 0" />
    </Svg>
  );
}

/** 鍵の付いた盾 (Tabler の shield-lock) */
function PrivacyIcon() {
  return (
    <Svg size={20}>
      <path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3" />
      <path d="M12 11m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
      <path d="M12 12l0 2.5" />
    </Svg>
  );
}
