import { useLocation } from "@solidjs/router";
import { createEffect, createMemo, createSignal, Match, onSettled, Switch } from "solid-js";

import { Loader } from "@/components/Loader";
import { LoginAgreementForm } from "@/components/LoginAgreementForm";
import { startGoogleLogin, useSessionState } from "@/lib/auth-client";

import { fetchClientName } from "../-lib/consent-api";
import { readConsentRequest } from "../-lib/consent-request";
import { ConsentForm } from "./ConsentForm";

import classes from "./ConsentPage.module.css";

// ログインの画面 (step="login") で、ログイン済みでも同意を出さないのは、同意のあとに Better Auth がまたログインの画面へ
// 送り返し、先へ進めないため
export function ConsentPage(props: { step: "login" | "consent" }) {
  const location = useLocation();
  const session = useSessionState();
  const request = createMemo(() => readConsentRequest(location.search));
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
