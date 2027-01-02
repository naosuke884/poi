// 行頭のインデントを CommonMark のように 3 スペースまでにしないのは、この板は IndentedCode を無効にしていて
// (markdown-parser.ts)、4 スペースやタブの後の `#` も見出しとして読むため
export const HEADING_RE = /^[ \t]*(#{1,6})(?:[ \t]+(.*))?$/;

export const LIST_MARKER_SOURCE = String.raw`[-+*]|\d{1,9}[.)]`;

export const LIST_ITEM_RE = new RegExp(String.raw`^([ \t]*)(${LIST_MARKER_SOURCE})([ \t]+)`);
