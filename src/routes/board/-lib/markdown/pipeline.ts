import { addBlankLines } from "./markdown-blank-lines";
import { addHeadingMarks } from "./markdown-heading-marks";
import { shortenLinkLabels } from "./markdown-link-labels";
import { linkPhoneNumbers } from "./markdown-phone-links";
import { addSourcePositions } from "./markdown-source-offset";
import { type MarkdownPass, markdownTree, type MdRoot } from "./markdown-tree";

/** 板の表示 (MarkdownView) で木に通す処理 */
export const BOARD_MARKDOWN_PASSES: readonly MarkdownPass[] = [
  addSourcePositions,
  addBlankLines,
  addHeadingMarks,
  shortenLinkLabels,
];

/**
 * タッチ操作の端末 (スマホ・タブレット) の板の表示で木に通す処理。電話番号をそのままかけられるようにする。
 * PC で電話番号をリンクにしないのは、押しても電話をかけられず、別のアプリが開くだけのことが多いため
 */
export const TOUCH_BOARD_MARKDOWN_PASSES: readonly MarkdownPass[] = [
  ...BOARD_MARKDOWN_PASSES,
  linkPhoneNumbers,
];

/**
 * Markdown を表示の要素の木にする。passes は表示 (MarkdownView) と同じものが既定。
 * 一部の処理だけで確かめるときに変える
 */
export function boardMarkdownTree(
  content: string,
  passes: readonly MarkdownPass[] = BOARD_MARKDOWN_PASSES,
): MdRoot {
  const tree = markdownTree(content);
  for (const pass of passes) pass(tree, content);
  return tree;
}
