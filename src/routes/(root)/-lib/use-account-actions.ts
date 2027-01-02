import { revalidate, useNavigate } from "@solidjs/router";
import { createSignal } from "solid-js";

import { authClient, startGoogleLogin } from "@/lib/auth-client";
import { clearOfflineCaches } from "@/lib/offline-caches";

// クライアントが推論した型を使わないのは、any になるため
export type DeviceSessions = {
  session: { token: string };
  user: { id: string; name: string; email: string; image?: string | null };
}[];

// 操作ごとに state を分けないのは、実行中はほかの項目を無効にするので、同時に 1 つしか走らないため
export const RUNNING_LABELS = {
  logout: "ログアウト中…",
  delete: "アカウント削除中…",
  switch: "アカウント切り替え中…",
} as const;
export type RunningAction = keyof typeof RUNNING_LABELS;

// oxlint-disable-next-line typescript/no-redundant-type-constituents -- "leaving" は string に含まれるが、特別な値として型にも書いておく
type Attempt = string | null | "leaving";

export function useAccountActions() {
  const navigate = useNavigate();
  const [runningAction, setRunningAction] = createSignal<RunningAction | null>(null);
  const [actionError, setActionError] = createSignal<string | null>(null);
  const [deviceSessions, setDeviceSessions] = createSignal<DeviceSessions>([]);

  const run = async (
    action: RunningAction,
    failMessage: string,
    attempt: () => Promise<Attempt>,
    after?: () => void,
  ) => {
    setActionError(null);
    setRunningAction(action);
    let result: Attempt;
    try {
      result = await attempt();
    } catch {
      result = failMessage;
    }
    if (result === "leaving") return;
    if (result === null) after?.();
    else setActionError(result);
    setRunningAction(null);
  };

  const clearCachesAndGoHome = (userIds?: string[]) => {
    clearOfflineCaches(userIds);
    revalidate();
    navigate("/");
  };

  const loadDeviceSessions = async () => {
    try {
      const { data: sessions } = await authClient.multiSession.listDeviceSessions();
      setDeviceSessions(sessions ?? []);
    } catch {
      // 一覧を空にしないのは、オフラインなどで取り直せなかっただけで、前の一覧を消すほどではないため
    }
  };

  const switchAccount = (sessionToken: string) =>
    run(
      "switch",
      "オフラインのためアカウントを切り替えられません",
      async () => {
        const { error } = await authClient.multiSession.setActive({ sessionToken });
        return error
          ? "切り替えられませんでした。もう一度そのアカウントでログインしてください"
          : null;
      },
      // セッションを取り直さないのは、setActive が useSession の再取得を起こすため
      () => revalidate(),
    );

  // ヘッダーのログインと違って規約への同意を取り直さないのは、押すのはすでに同意してログインしている本人なため
  const addAccount = () =>
    run(
      "switch",
      "ログインを開始できませんでした。接続を確認してもう一度お試しください",
      async () => {
        await startGoogleLogin();
        return "leaving";
      },
    );

  // この人のキャッシュだけを消さないのは、multiSession の signOut はこの端末の全アカウントを一括で外すため
  const logout = () =>
    run(
      "logout",
      "オフラインのためログアウトできません",
      async () => {
        const { error } = await authClient.signOut();
        // 失敗してもキャッシュを消さないのは、サーバ側で失敗したらセッションは有効なままのため
        return error ? "ログアウトできませんでした。時間をおいてもう一度お試しください" : null;
      },
      () => clearCachesAndGoHome(),
    );

  const deleteAccount = (userId: string) =>
    run(
      "delete",
      "オフラインのためアカウントを削除できません",
      async () => {
        const { error } = await authClient.deleteUser();
        return error
          ? "アカウントを削除できませんでした。一度ログアウトして再ログインし、もう一度お試しください"
          : null;
      },
      () => clearCachesAndGoHome([userId]),
    );

  return {
    runningAction,
    actionError,
    clearActionError: () => setActionError(null),
    deviceSessions,
    loadDeviceSessions,
    switchAccount,
    addAccount,
    logout,
    deleteAccount,
  };
}
