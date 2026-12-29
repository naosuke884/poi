import { BOARD_MAX_LENGTH, BOARD_MAX_SECTIONS } from "@shared/constants";
import { describe, expect, it } from "vite-plus/test";

import {
  applySaved,
  type BoardSection,
  type EditableSection,
  newSection,
  overLimitMessage,
  pruneExpired,
  sameDraft,
  toDraft,
  toEditable,
  toPutPayload,
} from "./board";

describe("toDraft / sameDraft", () => {
  it("空のセクションは保存対象にしない", () => {
    const sections = [{ ...newSection("a"), id: "x" }, newSection(""), newSection(" ")];
    expect(toDraft(sections).map((d) => d.content)).toEqual(["a", " "]);
  });

  it("id・内容・並び順が同じなら同じ", () => {
    const a = [
      { id: "1", content: "a", tagId: null, pinnedUntil: null },
      { id: null, content: "b", tagId: null, pinnedUntil: null },
    ];
    expect(
      sameDraft(a, [
        { id: "1", content: "a", tagId: null, pinnedUntil: null },
        { id: null, content: "b", tagId: null, pinnedUntil: null },
      ]),
    ).toBe(true);
    expect(sameDraft(a, [{ id: "1", content: "a", tagId: null, pinnedUntil: null }])).toBe(false);
    expect(
      sameDraft(a, [
        { id: "1", content: "a", tagId: null, pinnedUntil: null },
        { id: "2", content: "b", tagId: null, pinnedUntil: null },
      ]),
    ).toBe(false);
    expect(
      sameDraft(a, [
        { id: null, content: "b", tagId: null, pinnedUntil: null },
        { id: "1", content: "a", tagId: null, pinnedUntil: null },
      ]),
    ).toBe(false);
  });
});

describe("sameDraft", () => {
  it("タグだけが違っても、変更として扱う", () => {
    const saved = [{ id: "1", content: "a", tagId: "x", pinnedUntil: null }];
    expect(sameDraft([{ id: "1", content: "a", tagId: "x", pinnedUntil: null }], saved)).toBe(true);
    expect(sameDraft([{ id: "1", content: "a", tagId: null, pinnedUntil: null }], saved)).toBe(
      false,
    );
    expect(sameDraft([{ id: "1", content: "a", tagId: "y", pinnedUntil: null }], saved)).toBe(
      false,
    );
  });
});

describe("sameDraft のピン", () => {
  it("ピンだけが違っても、変更として扱う (HAY-286)", () => {
    const pin = "2026-12-30T15:00:00.000Z";
    const saved = [{ id: "1", content: "a", tagId: null, pinnedUntil: pin }];
    expect(sameDraft([{ id: "1", content: "a", tagId: null, pinnedUntil: pin }], saved)).toBe(true);
    expect(sameDraft([{ id: "1", content: "a", tagId: null, pinnedUntil: null }], saved)).toBe(
      false,
    );
  });
});

describe("toEditable", () => {
  it("タグを引き継ぎ、tagId の無い行 (タグの導入前に端末に残したキャッシュ。名前の tag が残るものも) はタグなしにする", () => {
    const [a, b, c] = toEditable([
      { id: "1", content: "a", tagId: "t1", pinnedUntil: null },
      { id: "2", content: "b" },
      { id: "3", content: "c", tag: "買い物" },
    ] as Parameters<typeof toEditable>[0]);
    expect(a!.tagId).toBe("t1");
    expect(b!.tagId).toBeNull();
    expect(c!.tagId).toBeNull();
    expect(c).not.toHaveProperty("tag");
  });

  it("サーバの id と期限を引き継ぎ、key は画面内で一意", () => {
    const [a, b] = toEditable([
      { id: "1", content: "a", expiresAt: "2026-10-01T00:00:00.000Z" },
      { id: "2", content: "b", expiresAt: "2026-10-02T00:00:00.000Z" },
    ] as Parameters<typeof toEditable>[0]);
    expect(a).toMatchObject({ id: "1", content: "a", expiresAt: "2026-10-01T00:00:00.000Z" });
    expect(a!.key).not.toBe(b!.key);
  });
});

describe("overLimitMessage", () => {
  it("上限内なら null", () => {
    expect(
      overLimitMessage([{ id: null, content: "a", tagId: null, pinnedUntil: null }]),
    ).toBeNull();
  });

  it("セクション数の上限を超えたらメッセージ", () => {
    const draft = Array.from({ length: BOARD_MAX_SECTIONS + 1 }, () => ({
      id: null,
      content: "a",
      tagId: null,
      pinnedUntil: null,
    }));
    expect(overLimitMessage(draft)).toMatch(/セクション数/);
  });

  it("文字数の上限は区切りの長さも含めて数える", () => {
    const half = "a".repeat(BOARD_MAX_LENGTH / 2);
    expect(
      overLimitMessage([{ id: null, content: half, tagId: null, pinnedUntil: null }]),
    ).toBeNull();
    expect(
      overLimitMessage([
        { id: null, content: half, tagId: null, pinnedUntil: null },
        { id: null, content: half, tagId: null, pinnedUntil: null },
      ]),
    ).toMatch(/文字数/);
  });
});

describe("pruneExpired", () => {
  const now = Date.parse("2026-09-23T00:00:00.000Z");
  const section = (id: string, content: string, expiresAt: string): EditableSection => ({
    ...newSection(content),
    id,
    createdAt: "2026-08-01T00:00:00.000Z",
    expiresAt,
  });
  const past = "2026-09-22T00:00:00.000Z";
  const future = "2026-10-01T00:00:00.000Z";

  it("期限切れが無ければ null", () => {
    expect(pruneExpired([section("1", "a", future), newSection("b")], [], now)).toBeNull();
  });

  it("期限を過ぎた保存済みのセクションを外す", () => {
    const keep = section("2", "b", future);
    const r = pruneExpired(
      [section("1", "a", past), keep],
      [
        { id: "1", content: "a", tagId: null, pinnedUntil: null },
        { id: "2", content: "b", tagId: null, pinnedUntil: null },
      ],
      now,
    )!;
    expect(r.next).toEqual([keep]);
    expect([...r.expiredIds]).toEqual(["1"]);
  });

  it("保存後に書き換えていたものは残し、id を外して新しいセクションにする", () => {
    const r = pruneExpired(
      [section("1", "a2", past)],
      [{ id: "1", content: "a", tagId: null, pinnedUntil: null }],
      now,
    )!;
    expect(r.next).toEqual([
      expect.objectContaining({ id: null, content: "a2", createdAt: null, expiresAt: null }),
    ]);
    expect([...r.expiredIds]).toEqual(["1"]);
  });

  it("保存後にタグだけを変えていたものは、書き換えていないものとして外す (新しい期限で作り直さない)", () => {
    const r = pruneExpired(
      [{ ...section("1", "a", past), tagId: "home" }, section("2", "b", future)],
      [
        { id: "1", content: "a", tagId: null, pinnedUntil: null },
        { id: "2", content: "b", tagId: null, pinnedUntil: null },
      ],
      now,
    )!;
    expect(r.next.map((s) => s.id)).toEqual(["2"]);
  });

  it("全部外れたら空のセクションを 1 つ残す", () => {
    const r = pruneExpired(
      [section("1", "a", past)],
      [{ id: "1", content: "a", tagId: null, pinnedUntil: null }],
      now,
    )!;
    expect(r.next).toEqual([
      expect.objectContaining({ id: null, content: "", tagId: null, pinnedUntil: null }),
    ]);
  });
});

describe("toPutPayload", () => {
  it("保存済みのセクションには createdAt を付ける", () => {
    expect(
      toPutPayload("u", "r1", [
        {
          id: "1",
          content: "a",
          tagId: "買い物",
          pinnedUntil: null,
          createdAt: "2026-09-01T00:00:00.000Z",
        },
        { id: null, content: "b", tagId: null, pinnedUntil: null, createdAt: null },
      ]),
    ).toEqual({
      userId: "u",
      revision: "r1",
      sections: [
        {
          id: "1",
          content: "a",
          tagId: "買い物",
          pinnedUntil: null,
          createdAt: "2026-09-01T00:00:00.000Z",
        },
        { id: null, content: "b", tagId: null, pinnedUntil: null },
      ],
    });
  });
});

describe("applySaved", () => {
  const section = (key: string, id: string | null, content: string): EditableSection => ({
    key,
    id,
    content,
    tagId: null,
    pinnedUntil: null,
    createdAt: id && "2026-09-01T00:00:00.000Z",
    expiresAt: id && "2026-10-01T00:00:00.000Z",
  });
  const row = (id: string, content: string) =>
    ({
      id,
      content,
      createdAt: "2026-09-20T00:00:00.000Z",
      expiresAt: "2026-10-20T00:00:00.000Z",
    }) as BoardSection;

  it("送ったセクションにサーバの id と期限を付け、送っていないものは id を外す", () => {
    const r = applySaved(
      [section("a", null, "x"), section("b", "2", "")],
      [{ key: "a", id: null, tagId: null, pinnedUntil: null }],
      [row("1", "x")],
      [{ id: "2", content: "y", tagId: null, pinnedUntil: null }],
    );
    expect(r).toEqual([
      {
        key: "a",
        id: "1",
        content: "x",
        tagId: null,
        pinnedUntil: null,
        createdAt: "2026-09-20T00:00:00.000Z",
        expiresAt: "2026-10-20T00:00:00.000Z",
      },
      {
        key: "b",
        id: null,
        content: "",
        tagId: null,
        pinnedUntil: null,
        createdAt: null,
        expiresAt: null,
      },
    ]);
  });

  it("期限切れで作られなかったものは外し、前回の保存の後に書き換えていたものは id を外して残す (issue #94)", () => {
    const r = applySaved(
      [section("a", "1", "x"), section("b", "2", "y2"), section("c", "3", "z")],
      [
        { key: "a", id: "1", tagId: null, pinnedUntil: null },
        { key: "b", id: "2", tagId: null, pinnedUntil: null },
        { key: "c", id: "3", tagId: null, pinnedUntil: null },
      ],
      [null, null, row("3", "z")],
      [
        { id: "1", content: "x", tagId: null, pinnedUntil: null },
        { id: "2", content: "y", tagId: null, pinnedUntil: null },
        { id: "3", content: "z", tagId: null, pinnedUntil: null },
      ],
    );
    expect(r.map((s) => [s.key, s.id, s.content])).toEqual([
      ["b", null, "y2"],
      ["c", "3", "z"],
    ]);
  });

  it("期限切れで作られなかったもののうち、前回の保存の後にタグだけを変えていたものは外す (新しい期限で作り直さない)", () => {
    const r = applySaved(
      [{ ...section("a", "1", "x"), tagId: "home" }, section("b", "2", "y")],
      [
        { key: "a", id: "1", tagId: "home", pinnedUntil: null },
        { key: "b", id: "2", tagId: null, pinnedUntil: null },
      ],
      [null, row("2", "y")],
      [
        { id: "1", content: "x", tagId: null, pinnedUntil: null },
        { id: "2", content: "y", tagId: null, pinnedUntil: null },
      ],
    );
    expect(r.map((s) => s.key)).toEqual(["b"]);
  });

  it("サーバが外したタグ (登録に無いタグ) は画面からも外し、保存中に付け替えたタグはそのまま残す", () => {
    const tagged = (key: string, id: string, tagId: string): EditableSection => ({
      ...section(key, id, "x"),
      tagId,
    });
    const r = applySaved(
      [tagged("a", "1", "消えたタグ"), tagged("b", "2", "付け替えた")],
      [
        { key: "a", id: "1", tagId: "消えたタグ", pinnedUntil: null },
        { key: "b", id: "2", tagId: "消えたタグ", pinnedUntil: null },
      ],
      [
        { ...row("1", "x"), tagId: null },
        { ...row("2", "x"), tagId: null },
      ],
      [],
    );
    expect(r.map((s) => [s.key, s.tagId])).toEqual([
      ["a", null],
      ["b", "付け替えた"],
    ]);
  });

  it("保存中にピンを押し直していなければサーバの保存したピンにし、押し直していれば手元のまま残す (HAY-286)", () => {
    const pin = "2026-12-30T15:00:00.000Z";
    const later = "2026-12-31T15:00:00.000Z";
    const r = applySaved(
      [section("a", "1", "x"), { ...section("b", "2", "x"), pinnedUntil: later }],
      [
        { key: "a", id: "1", tagId: null, pinnedUntil: pin },
        { key: "b", id: "2", tagId: null, pinnedUntil: pin },
      ],
      [
        { ...row("1", "x"), pinnedUntil: pin },
        { ...row("2", "x"), pinnedUntil: pin },
      ],
      [],
    );
    expect(r.map((s) => [s.key, s.pinnedUntil])).toEqual([
      ["a", null],
      ["b", later],
    ]);
  });

  it("全部外れたら空のセクションを 1 つ残す", () => {
    const r = applySaved(
      [section("a", "1", "x")],
      [{ key: "a", id: "1", tagId: null, pinnedUntil: null }],
      [null],
      [{ id: "1", content: "x", tagId: null, pinnedUntil: null }],
    );
    expect(r).toEqual([
      expect.objectContaining({ id: null, content: "", tagId: null, pinnedUntil: null }),
    ]);
  });
});
