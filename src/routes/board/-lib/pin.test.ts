import { describe, expect, it } from "vite-plus/test";

import { dayLeft, pinDay, pinUntil, shelfFirst, tomorrowPinUntil } from "./pin";

// UTC で作らないのは、テストを動かす環境のタイムゾーンによらず端末の暦の時刻にするため
const at = (hour: number, minute = 0, day = 29) => new Date(2026, 11, day, hour, minute).getTime();

describe("pinUntil", () => {
  it("押した端末の次の 0 時を、外れる時刻にする (HAY-286)", () => {
    expect(pinUntil(at(15))).toBe(new Date(at(0, 0, 30)).toISOString());
    expect(pinUntil(at(0))).toBe(new Date(at(0, 0, 30)).toISOString());
    expect(pinUntil(at(23, 59))).toBe(new Date(at(0, 0, 30)).toISOString());
  });
});

describe("tomorrowPinUntil", () => {
  it("押した端末の次の次の 0 時を、外れる時刻にする (HAY-302)", () => {
    expect(tomorrowPinUntil(at(15))).toBe(new Date(at(0, 0, 31)).toISOString());
    expect(tomorrowPinUntil(at(0))).toBe(new Date(at(0, 0, 31)).toISOString());
    expect(tomorrowPinUntil(at(23, 59))).toBe(new Date(at(0, 0, 31)).toISOString());
  });
});

describe("pinDay", () => {
  it("外れる時刻の手前までは留まり、その時刻からはピンなしとして扱う (HAY-286)", () => {
    const section = { pinnedUntil: new Date(at(0, 0, 30)).toISOString() };
    expect(pinDay(section, at(0, 0, 30) - 1)).toBe("today");
    expect(pinDay(section, at(0, 0, 30))).toBeNull();
    expect(pinDay(section, at(0, 0, 30) + 1)).toBeNull();
    expect(pinDay({ pinnedUntil: null }, at(12))).toBeNull();
  });

  it("外れる時刻が次の 0 時より後なら明日の棚、0 時を過ぎたら今日の棚にする (HAY-302)", () => {
    const section = { pinnedUntil: new Date(at(0, 0, 31)).toISOString() };
    expect(pinDay(section, at(15))).toBe("tomorrow");
    expect(pinDay(section, at(0, 0, 30) - 1)).toBe("tomorrow");
    expect(pinDay(section, at(0, 0, 30))).toBe("today");
    expect(pinDay(section, at(0, 0, 31))).toBeNull();
  });
});

describe("shelfFirst", () => {
  it("今日の棚、明日の棚、残りの順に、それぞれ板の並び順のまま並べる (HAY-302)", () => {
    const today = new Date(at(0, 0, 30)).toISOString();
    const tomorrow = new Date(at(0, 0, 31)).toISOString();
    const sections = [
      { key: "a", pinnedUntil: tomorrow },
      { key: "b", pinnedUntil: null },
      { key: "c", pinnedUntil: today },
      { key: "d", pinnedUntil: tomorrow },
    ];
    expect(shelfFirst(sections, at(15)).map((s) => s.key)).toEqual(["c", "a", "d", "b"]);
    expect(shelfFirst(sections, at(0, 0, 30)).map((s) => s.key)).toEqual(["a", "d", "b", "c"]);
  });

  it("留めているものを板の並び順のまま先頭に集め、残りはその後ろに元の順で並べる (HAY-286)", () => {
    const pin = new Date(at(0, 0, 30)).toISOString();
    const past = new Date(at(0)).toISOString();
    const sections = [
      { key: "a", pinnedUntil: null },
      { key: "b", pinnedUntil: pin },
      { key: "c", pinnedUntil: past },
      { key: "d", pinnedUntil: pin },
    ];
    expect(shelfFirst(sections, at(15)).map((s) => s.key)).toEqual(["b", "d", "a", "c"]);
    expect(shelfFirst(sections, at(0, 0, 30)).map((s) => s.key)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("dayLeft", () => {
  it("今日の残りの割合と、残り時間 (1 時間を切ったら分) を返す (HAY-286)", () => {
    expect(dayLeft(at(0))).toEqual({ ratio: 1, label: "ピンが外れるまで 24 時間" });
    expect(dayLeft(at(15))).toEqual({ ratio: 9 / 24, label: "ピンが外れるまで 9 時間" });
    expect(dayLeft(at(14, 30)).label).toBe("ピンが外れるまで 9 時間");
    expect(dayLeft(at(23)).label).toBe("ピンが外れるまで 1 時間");
    expect(dayLeft(at(23, 1)).label).toBe("ピンが外れるまで 59 分");
    expect(dayLeft(at(23, 59, 30)).label).toBe("ピンが外れるまで 1 分");
  });

  it("明日の棚は、次の次の 0 時までの残り時間を言う (HAY-302)", () => {
    expect(dayLeft(at(15), "tomorrow")).toEqual({
      ratio: 9 / 24,
      label: "ピンが外れるまで 33 時間",
    });
    expect(dayLeft(at(0), "tomorrow").label).toBe("ピンが外れるまで 48 時間");
  });
});
