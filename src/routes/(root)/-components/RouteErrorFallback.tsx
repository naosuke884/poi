import { revalidate } from "@solidjs/router";

import { Alert } from "@/components/Alert";
import { Button } from "@/components/Button";
import { OfflineError } from "@/lib/offline";
import { useDocumentTitle } from "@/lib/use-document-title";

import classes from "./RouteErrorFallback.module.css";
import typography from "@/components/typography.module.css";

export function RouteErrorFallback(props: { error: unknown; reset: () => void }) {
  const offline = () => props.error instanceof OfflineError;
  const title = () => (offline() ? "オフラインです" : "エラーが発生しました");
  useDocumentTitle(title);
  return (
    <div class={classes.root}>
      <Alert tone={offline() ? "attention" : "danger"} title={title()}>
        {props.error instanceof Error ? props.error.message : String(props.error)}
      </Alert>
      <div class={classes.actions}>
        <Button
          variant="default"
          onClick={() => {
            // reset だけにしないのは、失敗した読み込みを取り直さず、同じ失敗を描き直すだけになるため
            revalidate();
            props.reset();
          }}
        >
          再試行
        </Button>
        <a href="/" class={typography.link}>
          トップへ戻る
        </a>
      </div>
    </div>
  );
}
