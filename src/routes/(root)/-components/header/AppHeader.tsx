import { useLocation } from "@solidjs/router";

import { HeaderSlotTarget } from "@/components/HeaderSlot";

import { UserMenu } from "./user-menu/UserMenu";

import layout from "../RootLayout.module.css";
import classes from "./AppHeader.module.css";

/** 上部固定のヘッダー: 左にロゴ (トップへのリンク)、右にページごとの操作 (HeaderSlot) とユーザーメニュー */
export function AppHeader() {
  const location = useLocation();
  // 板は本文が列いっぱい (60rem) に広がる。それ以外のページは本文が 720px の列なので、ヘッダーの中身もその幅に揃える
  const wide = () => location.pathname.startsWith("/board");
  return (
    <header class={classes.header}>
      <div class={[layout.container, classes.bar, !wide() && classes.narrow]}>
        <a href="/" class={classes.logo}>
          <span class={classes.logoInner}>
            <img src="/icon.svg" alt="" width={24} height={24} class={classes.logoImage} />
            poi
          </span>
        </a>
        <div class={classes.actions}>
          <HeaderSlotTarget />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
