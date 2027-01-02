import { addBlankLines } from "./markdown-blank-lines";
import { addHeadingMarks } from "./markdown-heading-marks";
import { shortenLinkLabels } from "./markdown-link-labels";
import { linkPhoneNumbers } from "./markdown-phone-links";
import { addSourcePositions } from "./markdown-source-offset";
import { type MarkdownPass, markdownTree, type MdRoot } from "./markdown-tree";

export const BOARD_MARKDOWN_PASSES: readonly MarkdownPass[] = [
  addSourcePositions,
  addBlankLines,
  addHeadingMarks,
  shortenLinkLabels,
];

// PC で電話番号をリンクにしないのは、押しても電話をかけられず、別のアプリが開くだけのことが多いため
export const TOUCH_BOARD_MARKDOWN_PASSES: readonly MarkdownPass[] = [
  ...BOARD_MARKDOWN_PASSES,
  linkPhoneNumbers,
];

export function boardMarkdownTree(
  content: string,
  passes: readonly MarkdownPass[] = BOARD_MARKDOWN_PASSES,
): MdRoot {
  const tree = markdownTree(content);
  for (const pass of passes) pass(tree, content);
  return tree;
}
