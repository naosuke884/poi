import type { JSX } from "@solidjs/web";

// Tabler Icons (MIT) のアウトライン。パッケージを入れずインラインで置くのは、依存を増やさないため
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

export function PlusIcon(props: { size: number }) {
  return (
    <Svg size={props.size}>
      <path d="M12 5l0 14" />
      <path d="M5 12l14 0" />
    </Svg>
  );
}

export function CheckIcon(props: { size: number }) {
  return (
    <Svg size={props.size}>
      <path d="M5 12l5 5l10 -10" />
    </Svg>
  );
}

export function XIcon(props: { size: number }) {
  return (
    <Svg size={props.size}>
      <path d="M18 6l-12 12" />
      <path d="M6 6l12 12" />
    </Svg>
  );
}
