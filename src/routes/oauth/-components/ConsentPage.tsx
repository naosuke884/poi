import { useLocation } from "@solidjs/router";
import { createEffect, createMemo, createSignal, Match, onSettled, Switch } from "solid-js";

import { Loader } from "@/components/Loader";
import { LoginAgreementForm } from "@/components/LoginAgreementForm";
import { startGoogleLogin, useSessionState } from "@/lib/auth-client";

import { fetchClientName } from "../-lib/consent-api";
import { readConsentRequest } from "../-lib/consent-request";
import { ConsentForm } from "./ConsentForm";

import classes from "./ConsentPage.module.css";

/**
 * MCP クライアント (AI エージェント) を板につなぐ画面。Better Auth の認可サーバーが、ログインが要るとき (loginPage) は
 * step="login" で、同意が要るとき (consentPage) は step="consent" で送る。
 * ログインの画面では、ログイン済みでもログインからやり直させる (クライアントが prompt=login などで求めたとき)。
 * 同じ画面で同意を出すと、同意のあとに Better Auth がまたログインの画面へ送り返し、先へ進めない
 */
export function ConsentPage(props: { step: "login" | "consent" }) {
  const location = useLocation();
  const session = useSessionState();
  const request = createMemo(() => readConsentRequest(location.search));
  // undefined は読み込み中、null は手続きが無効 (期限切れ・署名が無い)
  const [clientName, setClientName] = createSignal<string | null | undefined>(undefined);
  createEffect(request, (current) => {
    setClientName(undefined);
    if (!current) {
      setClientName(null);
      return;
    }
    let cancelled = false;
    void fetchClientName(current)
      .catch(() => null)
      .then((name) => {
        if (!cancelled) setClientName(name);
      });
    return () => {
      cancelled = true;
    };
  });

  const [loginBusy, setLoginBusy] = createSignal(false);
  const [loginError, setLoginError] = createSignal<string | null>(null);
  // Google の画面からブラウザバックで戻ると、bfcache が busy のまま復元するので戻す (LoginModal と同じ)
  onSettled(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setLoginBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  });
  const login = async () => {
    setLoginBusy(true);
    setLoginError(null);
    try {
      await startGoogleLogin();
    } catch {
      setLoginError("ログインを開始できませんでした。接続を確認してもう一度お試しください");
      setLoginBusy(false);
    }
  };

  return (
    <div class={classes.page}>
      <section class={classes.card} aria-labelledby="consent-title">
        <Switch>
          <Match when={clientName() === null}>
            <h1 id="consent-title" class={classes.title} tabindex={-1}>
              接続できません
            </h1>
            <p role="alert" class={classes.text}>
              接続の手続きの期限が切れました。アプリからもう一度接続してください
            </p>
          </Match>
          <Match when={clientName() === undefined || session().isPending}>
            <h1 id="consent-title" class={classes.title} tabindex={-1}>
              アプリの接続
            </h1>
            <Loader class={classes.loader} />
          </Match>
          <Match when={request() && clientName()}>
            {(name) => (
              <>
                <h1 id="consent-title" class={classes.title} tabindex={-1}>
                  「{name()}」を poi に接続
                </h1>
                <Switch>
                  <Match when={props.step === "consent" && session().data?.user}>
                    {(user) => <ConsentForm request={request()!} account={user().email} />}
                  </Match>
                  <Match when={true}>
                    <LoginAgreementForm
                      busy={loginBusy()}
                      error={loginError()}
                      onLogin={() => void login()}
                    />
                  </Match>
                </Switch>
              </>
            )}
          </Match>
        </Switch>
      </section>
    </div>
  );
}
