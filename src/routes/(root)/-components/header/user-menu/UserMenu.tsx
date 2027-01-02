import { useLocation } from "@solidjs/router";
import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";

import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { buttonClass } from "@/components/button-class";
import { CONTACT_URL, X_URL } from "@/components/contact";
import { useSessionState } from "@/lib/auth-client";
import { readCachedUser } from "@/lib/session-cache";
import { useInAppBrowser } from "@/lib/use-in-app-browser";

import { useAccountActions } from "../../../-lib/use-account-actions";
import { useConnections } from "../../../-lib/use-connections";
import { useOnBackOnline, useOnline } from "../../../-lib/use-online";
import { Avatar } from "./Avatar";
import { ConnectionsModal } from "./ConnectionsModal";
import { DeleteAccountConfirmModal } from "./DeleteAccountConfirmModal";
import { InstallGuideModal, useInstallApp } from "./InstallGuideModal";
import { LoginButton } from "./LoginButton";
import { Menu, MenuAnchor, MenuDivider, MenuItem, MenuLabel, MenuLink } from "./Menu";
import { RunningStatus } from "./RunningStatus";

import skeleton from "./skeleton.module.css";
import classes from "./UserMenu.module.css";

export function UserMenu() {
  const session = useSessionState();
  const location = useLocation();
  const online = useOnline();
  const install = useInstallApp();
  const inAppBrowser = useInAppBrowser();
  const actions = useAccountActions();
  const [confirmingDelete, setConfirmingDelete] = createSignal(false);
  const connections = useConnections();
  const [showingConnections, setShowingConnections] = createSignal(false);
  const data = () => session().data;
  const error = createMemo(() => session().error);
  const cachedUser = createMemo(() => (error() ? readCachedUser() : null));
  const user = () => data()?.user ?? cachedUser();

  // 取得に失敗するたびに取り直さないのは、refetch → 失敗 → refetch … と無限に繰り返すため
  useOnBackOnline(() => {
    if (error()) void session().refetch();
  });

  // data だけで決めないのは、通信エラー時もセッションの data は前回の値が残るため
  const offline = () => !data() || !online();
  const busy = () => actions.runningAction() !== null;

  return (
    <Switch>
      <Match when={session().isPending}>
        <div class={[skeleton.skeleton, classes.skeleton]} />
      </Match>
      <Match when={!user()}>
        <Show when={inAppBrowser} fallback={<LoginButton />}>
          {/* ログインボタンを出さないのは、アプリ内ブラウザではログインが必ず失敗するため。
              / で出さないのは、行き先が同じで押しても何も起きないため */}
          <Show when={location.pathname !== "/"}>
            <a href="/" class={buttonClass({ size: "compact" })}>
              ログイン
            </a>
          </Show>
        </Show>
      </Match>
      <Match when={user()}>
        {(me) => (
          <div class={classes.root}>
            <Menu
              label={me().name}
              onOpen={() => {
                if (offline()) return;
                void actions.loadDeviceSessions();
                void connections.load();
              }}
              trigger={
                <>
                  {/* 狭い画面 (xs 未満) で名前を出さないのは、ヘッダーが折り返して 56px からはみ出すため */}
                  <Avatar src={me().image} />
                  <span class={classes.name}>{me().name}</span>
                </>
              }
            >
              {/* キャッシュから表示している間にメールを出さないのは、メールアドレスを端末に保存しないため (session-cache.ts) */}
              <MenuLabel>{data()?.user.email ?? me().name}</MenuLabel>
              <For
                each={actions.deviceSessions().filter((d) => d.user.id !== me().id)}
                keyed={(d) => d.user.id}
              >
                {(d) => (
                  <MenuItem
                    disabled={offline() || busy()}
                    leftSection={<Avatar src={d().user.image} />}
                    onClick={() => void actions.switchAccount(d().session.token)}
                  >
                    <span class={classes.sessionName}>{d().user.name}</span>
                    <span class={classes.sessionEmail}>{d().user.email}</span>
                  </MenuItem>
                )}
              </For>
              <MenuItem disabled={offline() || busy()} onClick={() => void actions.addAccount()}>
                アカウントを追加
              </MenuItem>
              <MenuDivider />
              <Show when={connections.connections().length > 0}>
                <MenuItem
                  onClick={() => {
                    connections.clearError();
                    setShowingConnections(true);
                  }}
                >
                  接続中のアプリ
                </MenuItem>
                <MenuDivider />
              </Show>
              <Show when={install.available()}>
                <MenuItem onClick={install.start}>ホーム画面に追加</MenuItem>
                <MenuDivider />
              </Show>
              <MenuLink href="/terms">利用規約</MenuLink>
              <MenuLink href="/privacy">プライバシーポリシー</MenuLink>
              <MenuAnchor href={CONTACT_URL}>問い合わせ</MenuAnchor>
              <MenuAnchor href={X_URL} newTab>
                X
              </MenuAnchor>
              <MenuDivider />
              <Show when={offline()}>
                <MenuLabel>オフライン (ログアウトはオンラインで)</MenuLabel>
              </Show>
              <MenuItem danger disabled={offline() || busy()} onClick={() => void actions.logout()}>
                ログアウト
              </MenuItem>
              <MenuItem
                danger
                disabled={offline() || busy()}
                onClick={() => setConfirmingDelete(true)}
              >
                アカウント削除
              </MenuItem>
            </Menu>
            {/* Modal をメニューの中に置かないのは、メニューを閉じたときに一緒に消えるため */}
            <ConnectionsModal
              opened={showingConnections()}
              onClose={() => setShowingConnections(false)}
              connections={connections.connections()}
              revoking={connections.revoking()}
              error={connections.error()}
              onRevoke={(clientId) => void connections.revoke(clientId)}
            />
            <InstallGuideModal opened={install.guide.opened()} onClose={install.guide.onClose} />
            <DeleteAccountConfirmModal
              opened={confirmingDelete()}
              onClose={() => setConfirmingDelete(false)}
              onConfirm={() => void actions.deleteAccount(me().id)}
            />
            <RunningStatus action={actions.runningAction()} />
            {/* エラーをヘッダーの中に出さないのは、狭くて読みにくいため */}
            <Show when={actions.actionError()}>
              {(message) => (
                <BottomLeftNotice
                  color="red"
                  role="alert"
                  closeLabel="エラーを閉じる"
                  onClose={actions.clearActionError}
                >
                  {message()}
                </BottomLeftNotice>
              )}
            </Show>
          </div>
        )}
      </Match>
    </Switch>
  );
}
