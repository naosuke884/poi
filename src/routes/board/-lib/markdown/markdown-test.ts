import type { MarkdownPass, MdNode, MdRoot } from "./markdown-tree";
import { boardMarkdownTree } from "./pipeline";

export function markdownHtml(source: string, passes: readonly MarkdownPass[] = []): string {
  return boardMarkdownTree(source, passes).children.map(toHtml).join("");
}

const VOID = new Set(["br", "hr", "input"]);

const escapeText = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

function toHtml(node: MdNode): string {
  if (node.type === "text") return escapeText(node.value);
  const attrs = Object.entries(node.attrs)
    .filter(([, value]) => value !== false)
    .map(([name, value]) =>
      value === true
        ? ` ${name}`
        : ` ${name}="${escapeText(String(value)).replaceAll('"', "&quot;")}"`,
    )
    .join("");
  if (VOID.has(node.tag)) return `<${node.tag}${attrs}/>`;
  return `<${node.tag}${attrs}>${node.children.map(toHtml).join("")}</${node.tag}>`;
}

// innerHTML で作らないのは、隣り合う文字のノードが 1 つにまとまり、画面に描いたときとノードの区切りが変わるため
export function markdownDom(source: string, passes: readonly MarkdownPass[] = []): HTMLElement {
  const root = document.createElement("div");
  root.append(...toNodes(boardMarkdownTree(source, passes)));
  return root;
}

function toNodes(node: MdRoot | MdNode): Node[] {
  if (node.type === "root") return node.children.flatMap(toNodes);
  if (node.type === "text") return [document.createTextNode(node.value)];
  const el = document.createElement(node.tag);
  for (const [name, value] of Object.entries(node.attrs)) {
    if (value === false) continue;
    el.setAttribute(name, value === true ? "" : String(value));
  }
  el.append(...node.children.flatMap(toNodes));
  return [el];
}
