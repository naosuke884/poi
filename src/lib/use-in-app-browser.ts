import { isInAppBrowser } from "@shared/in-app-browser";
import { isServer } from "@solidjs/web";

import { isStandalone } from "./install-prompt";

/**
 * UA だけで決めないのは、ホーム画面から開いた iOS の PWA も UA に Safari/ が無く WKWebView と同じ形になるため
 * (PWA で照合付きのログインが通るかは iPhone の実機で確かめる。HAY-42)。
 * 値を追わないのは、UA が開いている間に変わらないため
 */
export function useInAppBrowser(): boolean {
  if (isServer) return false;
  return isInAppBrowser(navigator.userAgent) && !isStandalone();
}
