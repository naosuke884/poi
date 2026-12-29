// ピン (今日やる): 押した端末の次の 0 時まで、メモを板の先頭の棚に集める

/** 時刻 now の次の 0 時 (端末の暦)。ピンが外れる時刻にする */
export function nextMidnight(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** ピンを押したときに付ける、外れる時刻 (ISO 文字列) */
export function pinUntil(now: number): string {
  return new Date(nextMidnight(now)).toISOString();
}

/** 時刻 now にピンが留まっているか。外れる時刻を過ぎていれば、保存し直す前でもピンなしとして扱う */
export function isPinned(section: { pinnedUntil: string | null }, now: number): boolean {
  return section.pinnedUntil !== null && Date.parse(section.pinnedUntil) > now;
}

/**
 * 画面に出す順: 留めているもの (棚) を先頭に、板の並び順のまま集め、残りをその後ろに並べる。
 * 板の並び (position) 自体は変えない (外れたら元の位置に戻る)
 */
export function shelfFirst<T extends { pinnedUntil: string | null }>(
  sections: readonly T[],
  now: number,
): T[] {
  const shelf: T[] = [];
  const rest: T[] = [];
  for (const s of sections) (isPinned(s, now) ? shelf : rest).push(s);
  return [...shelf, ...rest];
}

/**
 * 棚のタイマー: 今日の残り (0 時に 0、直後の 0 時過ぎに 1 に近い。1 日の長さは端末の暦の今日のもの) と、
 * 残り時間の言い方 (「ピンが外れるまで 9 時間」。1 時間を切ったら分)
 */
export function dayLeft(now: number): { ratio: number; label: string } {
  const end = nextMidnight(now);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const left = end - now;
  const ratio = left / (end - start.getTime());
  const minutes = Math.ceil(left / 60_000);
  const time = minutes >= 60 ? `${Math.floor(minutes / 60)} 時間` : `${minutes} 分`;
  return { ratio, label: `ピンが外れるまで ${time}` };
}
