import { MCP_SCOPES } from "@shared/mcp";
import { createEffect, For, Show } from "solid-js";

import { Button } from "@/components/Button";

import type { Connection } from "../../../-lib/use-connections";
import { Modal } from "../../Modal";

import classes from "./ConnectionsModal.module.css";
import contentClasses from "./modal-content.module.css";

/**
 * 接続中のアプリ (板につないだ MCP クライアント) の一覧と解除 (UserMenu から開く)。
 * 最後の 1 つを解除したら閉じる (空の一覧は見せない。メニューの項目も消える)
 */
export function ConnectionsModal(props: {
  opened: boolean;
  onClose: () => void;
  connections: Connection[];
  /** 解除している途中のクライアント */
  revoking: string | null;
  error: string | null;
  onRevoke: (clientId: string) => void;
}) {
  createEffect(
    () => props.opened && props.connections.length === 0,
    (empty) => {
      if (empty) props.onClose();
    },
  );
  return (
    <Modal opened={props.opened} onClose={props.onClose} title="接続中のアプリ">
      <div class={contentClasses.stack}>
        <ul class={classes.list}>
          <For each={props.connections} keyed={(c) => c.clientId}>
            {(connection) => (
              <li class={classes.item}>
                <div class={classes.body}>
                  <span class={classes.name}>{connection().name ?? connection().clientId}</span>
                  <span class={classes.scopes}>
                    {connection()
                      .scopes.map((scope) => MCP_SCOPES[scope])
                      .join("・")}
                  </span>
                </div>
                <Button
                  size="compact"
                  variant="outline-danger"
                  loading={props.revoking === connection().clientId}
                  disabled={props.revoking !== null}
                  aria-label={`${connection().name ?? connection().clientId} の接続を解除`}
                  onClick={() => props.onRevoke(connection().clientId)}
                >
                  解除
                </Button>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.error}>
          {(message) => (
            <p role="alert" class={contentClasses.error}>
              {message()}
            </p>
          )}
        </Show>
      </div>
    </Modal>
  );
}
