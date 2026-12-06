import { createSignal } from "solid-js";

import { Button } from "@/components/Button";

import { LoginModal } from "./LoginModal";

/**
 * ヘッダーのログインボタン。ログイン専用ページは無く、押すと規約への同意を取るモーダルを開き、
 * そこから Google OAuth を始める
 */
export function LoginButton() {
  const [opened, setOpened] = createSignal(false);
  return (
    <>
      <Button size="compact" aria-haspopup="dialog" onClick={() => setOpened(true)}>
        Google でログインして始める
      </Button>
      <LoginModal opened={opened()} onClose={() => setOpened(false)} />
    </>
  );
}
