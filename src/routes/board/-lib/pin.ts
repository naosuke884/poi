// ピン: 今日やる (押した端末の次の 0 時まで) と、明日に送る (次の次の 0 時まで)。留めたメモは板の先頭の棚に集める

/** 時刻 now の次の 0 時 (端末の暦)。今日やるピンが外れる時刻にする */
export function nextMidnight(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** 時刻 now の次の次の 0 時。明日に送ったピンが外れる時刻にする */
function midnightAfterNext(now: number): number {
  return nextMidnight(nextMidnight(now));
}

/** 今日やるピンを押したときに付ける、外れる時刻 (ISO 文字列) */
export function pinUntil(now: number): string {
  return new Date(nextMidnight(now)).toISOString();
}

/** 明日に送ったときに付ける、外れる時刻 (ISO 文字列)。次の 0 時を過ぎると今日やるメモになる */
export function tomorrowPinUntil(now: number): string {
  return new Date(midnightAfterNext(now)).toISOString();
}

/** どの棚に留まっているか (今日 / 明日)。null は留めていない */
export type PinDay = "today" | "tomorrow";

/**
 * 時刻 now にどの棚に留まっているか。外れる時刻を過ぎていれば、保存し直す前でもピンなしとして扱う。
 * 外れる時刻が次の 0 時より後なら明日の棚 (見る端末の 0 時で決めるので、時差のある端末ではずれて見えることがある)
 */
export function pinDay(section: { pinnedUntil: string | null }, now: number): PinDay | null {
  if (section.pinnedUntil === null) return null;
  const until = Date.parse(section.pinnedUntil);
  if (until <= now) return null;
  return until <= nextMidnight(now) ? "today" : "tomorrow";
}

/**
 * 画面に出す順: 今日の棚、明日の棚、残りの順に、それぞれ板の並び順のまま並べる。
 * 板の並び (position) 自体は変えない (外れたら元の位置に戻る)
 */
export function shelfFirst<T extends { pinnedUntil: string | null }>(
  sections: readonly T[],
  now: number,
): T[] {
  const today: T[] = [];
  const tomorrow: T[] = [];
  const rest: T[] = [];
  for (const s of sections) {
    const day = pinDay(s, now);
    (day === "today" ? today : day === "tomorrow" ? tomorrow : rest).push(s);
  }
  return [...today, ...tomorrow, ...rest];
}

/** 残り時間の言い方 (「ピンが外れるまで 9 時間」。1 時間を切ったら分) */
function leftLabel(left: number): string {
  const minutes = Math.ceil(left / 60_000);
  const time = minutes >= 60 ? `${Math.floor(minutes / 60)} 時間` : `${minutes} 分`;
  return `ピンが外れるまで ${time}`;
}

/**
 * 棚のタイマー: 今日の残り (0 時に 0、直後の 0 時過ぎに 1 に近い。1 日の長さは端末の暦の今日のもの) と、
 * 棚のピンが外れるまでの残り時間の言い方。明日の棚は次の次の 0 時までを数える
 */
export function dayLeft(now: number, day: PinDay = "today"): { ratio: number; label: string } {
  const end = nextMidnight(now);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const ratio = (end - now) / (end - start.getTime());
  const until = day === "today" ? end : midnightAfterNext(now);
  return { ratio, label: leftLabel(until - now) };
}
