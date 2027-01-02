type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function isStandalone(): boolean {
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  } catch {}
  // display-mode だけを見ないのは、iOS の Safari が返さないため
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export type InstallState = {
  canPrompt: boolean;
  installed: boolean;
};

export type InstallEvent = "beforeinstallprompt" | "prompt" | "appinstalled";

/**
 * prompt で canPrompt を true のまま残さないのは、prompt() は 1 回しか使えず、同じイベントでは二度出せないため。
 * appinstalled で display-mode を読み直さないのは、追加されたあともこのタブはブラウザのままなので、
 * installed が false のままになり、メニューの導線が消えないため
 */
export function nextInstallState(state: InstallState, event: InstallEvent): InstallState {
  switch (event) {
    case "beforeinstallprompt":
      return { canPrompt: true, installed: state.installed };
    case "prompt":
      return { canPrompt: false, installed: state.installed };
    case "appinstalled":
      return { canPrompt: false, installed: true };
  }
}

let deferred: BeforeInstallPromptEvent | null = null;
// 変わっていないときに作り直さないのは、購読する側 (useInstallState) が同じ内容で描き直すため
let snapshot: InstallState = { canPrompt: false, installed: false };
const listeners = new Set<() => void>();

function update(next: InstallState) {
  if (next.canPrompt === snapshot.canPrompt && next.installed === snapshot.installed) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  snapshot = { canPrompt: false, installed: isStandalone() };
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    update(nextInstallState(snapshot, "beforeinstallprompt"));
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    update(nextInstallState(snapshot, "appinstalled"));
  });
}

export function subscribeInstallState(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export const getInstallState = () => snapshot;

export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  update(nextInstallState(snapshot, "prompt"));
  try {
    await event.prompt();
  } catch {
    return false;
  }
  return true;
}
