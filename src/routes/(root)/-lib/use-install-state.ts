import { useSyncExternalStore } from "react";

import { getInstallState, type InstallState, subscribeInstallState } from "@/lib/install-prompt";

// ビルド時のプリレンダー (window が無い) では、まだ何も分からない状態として描く
const getServerInstallState = (): InstallState => ({ canPrompt: false, installed: false });

/** ホーム画面への追加の状態 (install-prompt.ts) を追う */
export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstallState, getInstallState, getServerInstallState);
}
