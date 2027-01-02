export function nextMidnight(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function midnightAfterNext(now: number): number {
  return nextMidnight(nextMidnight(now));
}

export function pinUntil(now: number): string {
  return new Date(nextMidnight(now)).toISOString();
}

export function tomorrowPinUntil(now: number): string {
  return new Date(midnightAfterNext(now)).toISOString();
}

export type PinDay = "today" | "tomorrow";

export function pinDay(section: { pinnedUntil: string | null }, now: number): PinDay | null {
  if (section.pinnedUntil === null) return null;
  const until = Date.parse(section.pinnedUntil);
  if (until <= now) return null;
  return until <= nextMidnight(now) ? "today" : "tomorrow";
}

// 板の並び (position) ごと先頭へ動かさないのは、ピンが外れたら元の位置に戻すため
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

function leftLabel(left: number): string {
  const minutes = Math.ceil(left / 60_000);
  const time = minutes >= 60 ? `${Math.floor(minutes / 60)} 時間` : `${minutes} 分`;
  return `ピンが外れるまで ${time}`;
}

export function dayLeft(now: number, day: PinDay = "today"): { ratio: number; label: string } {
  const end = nextMidnight(now);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const ratio = (end - now) / (end - start.getTime());
  const until = day === "today" ? end : midnightAfterNext(now);
  return { ratio, label: leftLabel(until - now) };
}
