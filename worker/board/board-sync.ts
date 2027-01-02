export type ExistingSection = {
  id: string;
  content: string;
  position: number;
  tagId: string | null;
  pinnedUntil: Date | null;
};

// tagId / pinnedUntil の項目が無いのを「タグなし」「ピンなし」として扱わないのは、項目を知らない送り手
// (導入前から開いたままのページ) の自動保存のたびに、全部のタグやピンが消えるため
export type IncomingSection = {
  id: string | null;
  content: string;
  createdAt?: string;
  tagId?: string | null;
  pinnedUntil?: string | null;
};

// pinnedUntil を ISO 文字列のままにしないのは、JSON に入れて json_each で列に書くので、列と同じ形 (epoch ミリ秒) にするため
type SectionWrite = {
  id: string;
  content: string;
  position: number;
  tagId: string | null;
  pinnedUntil: number | null;
};

export type BoardSyncPlan = {
  updates: SectionWrite[];
  inserts: SectionWrite[];
  deletes: string[];
  ids: (string | null)[];
};

/**
 * 期限切れの知らない id を新規として作り直さないのは、期限を過ぎて消えた行を、それを知らない古いタブが送り返してくると
 * 消えた行が戻るため (issue #94)。期限切れの判定を createdAt だけにしないのは、保持日数を短く設定できた頃の行は
 * createdAt + 30 日より早く期限が来るため (HAY-60)
 */
export function planBoardSync(
  existing: ExistingSection[],
  sections: IncomingSection[],
  expiredCreatedAt: Date,
  expiredIds: ReadonlySet<string>,
  newId: () => string = () => crypto.randomUUID(),
): BoardSyncPlan {
  const byId = new Map(existing.map((row) => [row.id, row]));
  const kept = new Set<string>();
  const plan: BoardSyncPlan = { updates: [], inserts: [], deletes: [], ids: [] };
  let position = 0;
  for (const section of sections) {
    const row = section.id !== null && !kept.has(section.id) ? byId.get(section.id) : undefined;
    // 同じ id の 2 つ目以降 (byId にはある) の期限を createdAt で判定しないのは、期限が createdAt + 30 日より後の行
    // (保持日数を長く設定できた頃のもの) は createdAt が古くてもまだ見えていて、見えている行の写しを捨ててしまうため
    if (
      section.id !== null &&
      !byId.has(section.id) &&
      isExpired(section.id, section.createdAt, expiredCreatedAt, expiredIds)
    ) {
      plan.ids.push(null);
      continue;
    }
    if (!row) {
      const id = newId();
      plan.inserts.push({
        id,
        content: section.content,
        position,
        tagId: section.tagId ?? null,
        pinnedUntil: toMs(section.pinnedUntil ?? null),
      });
      plan.ids.push(id);
    } else {
      kept.add(row.id);
      plan.ids.push(row.id);
      const tagId = section.tagId === undefined ? row.tagId : section.tagId;
      const pinnedUntil =
        section.pinnedUntil === undefined
          ? (row.pinnedUntil?.getTime() ?? null)
          : toMs(section.pinnedUntil);
      if (
        row.content !== section.content ||
        row.position !== position ||
        row.tagId !== tagId ||
        (row.pinnedUntil?.getTime() ?? null) !== pinnedUntil
      ) {
        plan.updates.push({ id: row.id, content: section.content, position, tagId, pinnedUntil });
      }
    }
    position++;
  }
  plan.deletes = existing.filter((row) => !kept.has(row.id)).map((row) => row.id);
  return plan;
}

function toMs(iso: string | null): number | null {
  return iso === null ? null : new Date(iso).getTime();
}

function isExpired(
  id: string,
  createdAt: string | undefined,
  expiredCreatedAt: Date,
  expiredIds: ReadonlySet<string>,
): boolean {
  if (expiredIds.has(id)) return true;
  return createdAt !== undefined && new Date(createdAt).getTime() <= expiredCreatedAt.getTime();
}

export function dropUnregisteredTags<T extends IncomingSection>(
  sections: T[],
  registered: ReadonlySet<string>,
): T[] {
  return sections.map((section) =>
    typeof section.tagId === "string" && !registered.has(section.tagId)
      ? { ...section, tagId: null }
      : section,
  );
}
