import { MCP_SCOPES } from "@shared/mcp";
import { createSignal, For, Show } from "solid-js";

import { Button } from "@/components/Button";

import { answerConsent } from "../-lib/consent-api";
import type { ConsentRequest } from "../-lib/consent-request";

import classes from "./ConsentPage.module.css";

export function ConsentForm(props: { request: ConsentRequest; account: string }) {
  const [busy, setBusy] = createSignal<"accept" | "deny" | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const answer = async (accept: boolean) => {
    setBusy(accept ? "accept" : "deny");
    setError(null);
    try {
      window.location.assign(await answerConsent(props.request, accept));
      // busy を戻さないのは、クライアントへ移るため
    } catch {
      setError(
        "接続の手続きの期限が切れたか、通信できませんでした。アプリからもう一度接続してください",
      );
      setBusy(null);
    }
  };
  return (
    <div class={classes.stack}>
      <dl class={classes.details}>
        <div>
          <dt>アカウント</dt>
          <dd>{props.account}</dd>
        </div>
        <div>
          <dt>許可すること</dt>
          <dd>
            <ul class={classes.scopes}>
              <For each={props.request.scopes}>{(scope) => <li>{MCP_SCOPES[scope]}</li>}</For>
            </ul>
          </dd>
        </div>
        <Show when={props.request.redirectHost}>
          {(host) => (
            <div>
              <dt>接続先</dt>
              <dd>{host()}</dd>
            </div>
          )}
        </Show>
      </dl>
      <Show when={error()}>
        {(message) => (
          <p role="alert" class={classes.error}>
            {message()}
          </p>
        )}
      </Show>
      <div class={classes.actions}>
        <Button
          variant="light"
          loading={busy() === "deny"}
          disabled={busy() !== null}
          onClick={() => void answer(false)}
        >
          許可しない
        </Button>
        <Button
          loading={busy() === "accept"}
          disabled={busy() !== null}
          onClick={() => void answer(true)}
        >
          許可する
        </Button>
      </div>
    </div>
  );
}
