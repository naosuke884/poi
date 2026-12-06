import type { JSX } from "@solidjs/web";

/**
 * Tabler Icons (MIT) のアウトラインをそのまま使うための外枠 (依存を増やさないためインライン)。
 * 中身 (path) は使う側が置き、ここで viewBox と線のスタイルを揃える。size は表示サイズ (px)
 */
export function Svg(props: { size: number; children: JSX.Element }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      stroke-width={2}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

// 板のあちこちで使う形 (大きさだけ違う)。1 か所でしか使わない形は、使う側で Svg に path を置く

/** + (セクションの追加・タグの作成) */
export function PlusIcon(props: { size: number }) {
  return (
    <Svg size={props.size}>
      <path d="M12 5l0 14" />
      <path d="M5 12l14 0" />
    </Svg>
  );
}

/** ✓ (できた・選んでいる) */
export function CheckIcon(props: { size: number }) {
  return (
    <Svg size={props.size}>
      <path d="M5 12l5 5l10 -10" />
    </Svg>
  );
}

/** × (できなかった・外す) */
export function XIcon(props: { size: number }) {
  return (
    <Svg size={props.size}>
      <path d="M18 6l-12 12" />
      <path d="M6 6l12 12" />
    </Svg>
  );
}
