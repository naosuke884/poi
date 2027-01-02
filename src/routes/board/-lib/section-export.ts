export async function copySectionText(content: string): Promise<void> {
  await navigator.clipboard.writeText(content);
}

// 各セクションの頭と末尾の空行を残さないのは、板の上でカードの高さを揃えるために残した空行が、つなぎ目で何行も続くため
export function joinSectionsText(contents: readonly string[]): string {
  return contents
    .filter((c) => c.trim() !== "")
    .map((c) => c.replace(/^(?:[ \t]*\n)+/, "").trimEnd())
    .join("\n\n");
}
