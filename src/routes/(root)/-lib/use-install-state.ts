import type { Accessor } from "solid-js";

import { fromExternalStore } from "@/lib/external-store";
import { getInstallState, type InstallState, subscribeInstallState } from "@/lib/install-prompt";

const SERVER_INSTALL_STATE: InstallState = { canPrompt: false, installed: false };

export function useInstallState(): Accessor<InstallState> {
  return fromExternalStore(subscribeInstallState, getInstallState, SERVER_INSTALL_STATE);
}
