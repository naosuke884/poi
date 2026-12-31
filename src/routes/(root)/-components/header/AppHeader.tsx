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
        <a href="/" class={classes.logo} aria-label="poi">
          <AppLogo />
        </a>
        <div class={classes.actions}>
          <HeaderSlotTarget />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

// <img> にしないのは、配色 (ライト・ダーク) で色を変えるため。img の中の SVG にはページの CSS 変数が届かない
function AppLogo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 547 231"
      class={classes.logoImage}
      aria-hidden="true"
    >
      <path
        class={classes.logoMark}
        fill-rule="evenodd"
        d="M53.37 8.22L101.37 0.22A16 16 0 0 1 107.14 0.31L147.14 8.31A16 16 0 0 1 157.31 15.12L189.31 63.12A16 16 0 0 1 191.78 74.63L183.78 122.63A16 16 0 0 1 179.31 131.31L139.31 171.31A16 16 0 0 1 128 176L80 176A16 16 0 0 1 71.12 173.31L23.12 141.31A16 16 0 0 1 16.82 133.06L0.82 85.06A16 16 0 0 1 2.98 70.7L42.98 14.7A16 16 0 0 1 53.37 8.22ZM38 80a18 18 0 1 0 36 0a18 18 0 1 0 -36 0ZM118 80a18 18 0 1 0 36 0a18 18 0 1 0 -36 0ZM72.37 110.53L82 118.24L91.63 110.53A7 7 0 0 1 100.37 110.53L110 118.24L119.63 110.53A7 7 0 0 1 128.37 121.47L114.37 132.67A7 7 0 0 1 105.63 132.67L96 124.96L86.37 132.67A7 7 0 0 1 77.63 132.67L63.63 121.47A7 7 0 0 1 72.37 110.53Z"
      />
      <path
        class={classes.logoText}
        fill-rule="evenodd"
        d="M232 116A60 60 0 1 1 262 167.96L262 216A15 15 0 0 1 232 216ZM262 116a30 30 0 1 0 60 0a30 30 0 1 0 -60 0ZM372 116a60 60 0 1 0 120 0a60 60 0 1 0 -120 0ZM402 116a30 30 0 1 0 60 0a30 30 0 1 0 -60 0ZM517 71A15 15 0 0 1 547 71L547 161A15 15 0 0 1 517 161ZM517 26a15 15 0 1 0 30 0a15 15 0 1 0 -30 0Z"
      />
    </svg>
  );
}
