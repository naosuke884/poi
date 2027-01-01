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
  // アカウント操作 (切り替え / 追加 / ログアウト / 削除) と実行中の状態・失敗の文言
  const actions = useAccountActions();
  const [confirmingDelete, setConfirmingDelete] = createSignal(false);
  // 板につないだ MCP クライアント。1 つも無ければメニューに項目を出さない
  const connections = useConnections();
  const [showingConnections, setShowingConnections] = createSignal(false);
  const data = () => session().data;
  const error = createMemo(() => session().error);
  // セッション取得が通信エラーで失敗したら (オフライン)、前回ログインしていたユーザーを表示する
  const cachedUser = createMemo(() => (error() ? readCachedUser() : null));
  const user = () => data()?.user ?? cachedUser();

  // オフライン → オンラインに戻った瞬間だけセッションを取り直す (エラーのまま残らないように)。
  // 取得に失敗するたびに refetch → 失敗 → refetch … と無限に繰り返さないよう、復帰のエッジだけで判定する
  useOnBackOnline(() => {
    if (error()) void session().refetch();
  });

  // キャッシュから表示している間、またはオフラインの間はログアウトできない (サーバに届かない)。
  // 通信エラー時もセッションの data は前回の値が残るため、navigator.onLine も見る
  const offline = () => !data() || !online();
  const busy = () => actions.runningAction() !== null;

  return (
    <Switch>
      <Match when={session().isPending}>
        <div class={[skeleton.skeleton, classes.skeleton]} />
      </Match>
      <Match when={!user()}>
        <Show when={inAppBrowser} fallback={<LoginButton />}>
          {/* アプリ内ブラウザではログインが必ず失敗するので、ボタンの代わりに、開き直す案内のあるランディングへ。
              ランディング表示中 (=/) は行き先が同じで押しても何も起きないため出さない */}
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
            {/* 他アカウントと接続中のアプリの一覧はメニューを開くたびに取り直す (オフラインでは取れないので前のまま) */}
            <Menu
              label={me().name}
              onOpen={() => {
                if (offline()) return;
                void actions.loadDeviceSessions();
                void connections.load();
              }}
              trigger={
                <>
                  {/* 狭い画面 (xs 未満) では名前を出す幅が無い (ヘッダーが折り返して 56px からはみ出す) ので
                      アイコンだけにする (誰でログインしているかはメニューのメール (オフライン中は名前) で分かる) */}
                  <Avatar src={me().image} />
                  <span class={classes.name}>{me().name}</span>
                </>
              }
            >
              {/* キャッシュから表示している間はメールアドレスが無い (端末に保存しない。session-cache.ts) ので名前を出す */}
              <MenuLabel>{data()?.user.email ?? me().name}</MenuLabel>
              {/* この端末でログイン中の他アカウント (multiSession)。押すとそのまま切り替わる。
                  今表示しているアカウントは除く (一覧には自分も含まれる) */}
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
                    {/* 同名アカウント (仕事用 / 個人用など) を見分けられるようメールも出す */}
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
              {/* スマホでホーム画面にまだ追加していない人だけに出す (InstallGuideModal を参照) */}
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
            {/* メニューの中だと閉じたときに一緒に消えるので、Modal はメニューの外に置く */}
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
            {/* エラーは他の通知と同じく左下に出す (ヘッダー内だと狭くて読みにくい) */}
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
