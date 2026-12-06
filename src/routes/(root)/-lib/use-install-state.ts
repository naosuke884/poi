import type { Accessor } from "solid-js";

import { fromExternalStore } from "@/lib/external-store";
import { getInstallState, type InstallState, subscribeInstallState } from "@/lib/install-prompt";

// ビルド時のプリレンダー (window が無い) では、まだ何も分からない状態として描く
const SERVER_INSTALL_STATE: InstallState = { canPrompt: false, installed: false };

/** ホーム画面への追加の状態 (install-prompt.ts) を追う */
export function useInstallState(): Accessor<InstallState> {
  return fromExternalStore(subscribeInstallState, getInstallState, SERVER_INSTALL_STATE);
}
