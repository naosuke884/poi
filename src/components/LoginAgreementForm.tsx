import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";

import { Button } from "./Button";
import { Svg } from "./TablerIcon";
import { VisuallyHidden } from "./VisuallyHidden";

import classes from "./LoginAgreementForm.module.css";

/**
 * 利用規約とプライバシーポリシーへの同意を取ってから、Google でログインするフォーム。
 * 同意のチェックを入れるまで Google のログインボタンは押せない (ヘッダーのログインのモーダルと、MCP クライアントの接続の画面で使う)。
 * 描き直すたびに同意のチェックは外れた状態に戻る。
 * 規約へのリンクはフッターにもあるが、押す場所の近くで示さないと規約に同意したとは言いにくい (民法 548 条の 2)
 */
export function LoginAgreementForm(props: {
  busy: boolean;
  error: string | null;
  onLogin: () => void;
}) {
  const [agreed, setAgreed] = createSignal(false);
  return (
    <div class={classes.stack}>
      {/* 同意する文書と同意のチェックを 1 つの枠に入れ、何に同意するのかを枠の形で見せる */}
      <div class={classes.agreement}>
        <ul class={classes.documents}>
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
        <label class={classes.consent}>
          {/* 開いたときはここにフォーカスを置く (既定だと見出しの × に乗る) */}
          <input
            type="checkbox"
            class={classes.checkbox}
            checked={agreed()}
            disabled={props.busy}
            onChange={(e) => setAgreed(e.currentTarget.checked)}
            data-autofocus
          />
          利用規約とプライバシーポリシーに同意する
        </label>
      </div>
      <Show when={props.error}>
        {(message) => (
          <p role="alert" class={classes.error}>
            {message()}
          </p>
        )}
      </Show>
      <Button
        size="md"
        fullWidth
        disabled={!agreed()}
        loading={props.busy}
        onClick={() => props.onLogin()}
      >
        Google でログイン
      </Button>
    </div>
  );
}

/** 同意する文書へのリンク。行全体を押せる */
function DocumentLink(props: { href: string; icon: JSX.Element; children: string }) {
  return (
    // 同じタブで開くとモーダルが閉じて、読んだ後にまた開き直すことになるので、別のタブで開く
    <a href={props.href} target="_blank" rel="noopener noreferrer" class={classes.document}>
      <span class={classes.documentIcon}>{props.icon}</span>
      <span class={classes.documentName}>{props.children}</span>
      <VisuallyHidden>（新しいタブで開く）</VisuallyHidden>
      <span class={classes.opensInNewTab}>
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
