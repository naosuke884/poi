import { revalidate } from "@solidjs/router";

import { Alert } from "@/components/Alert";
import { Button } from "@/components/Button";
import { OfflineError } from "@/lib/offline";
import { useDocumentTitle } from "@/lib/use-document-title";

import classes from "./RouteErrorFallback.module.css";
import typography from "@/components/typography.module.css";

/**
 * ページのデータの読み込みが失敗したときの表示 (RootLayout の Errored)。
 * オフライン起因 (OfflineError: キャッシュも無くて表示できない) は黄色で区別し、
 * 「再試行」でデータを取り直せるようにする。オンライン復帰時は OfflineBanner が自動で取り直す。
 */
export function RouteErrorFallback(props: { error: unknown; reset: () => void }) {
  const offline = () => props.error instanceof OfflineError;
  const title = () => (offline() ? "オフラインです" : "エラーが発生しました");
  // 見出し (h1) は無いので、遷移後のフォーカスは #main に移る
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
            // 失敗した読み込みは取り直しの対象にしてから描き直す (reset だけだと同じ失敗を描き直すだけ)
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
