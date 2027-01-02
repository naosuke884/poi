export type SaveStatus = "dirty" | "saving" | "saved" | "offline" | "error";

export type SaveState = {
  status: SaveStatus;
  errorMessage: string | null;
  retry: () => void;
};

export type SaveAnnouncement = { alert: string; status: string };

export const NO_SAVE_ANNOUNCEMENT: SaveAnnouncement = { alert: "", status: "" };

// 状態が変わるたびに読み上げないのは、入力のたびに「未保存の変更があります」→「保存中…」→「保存済み」と
// 割り込みが続くため (#113)
export function nextSaveAnnouncement(
  prev: SaveAnnouncement,
  status: SaveStatus,
  problem: string | null,
): SaveAnnouncement {
  switch (status) {
    case "offline":
    case "error":
      return { alert: problem ?? "", status: "" };
    case "saved":
      return prev.alert || prev.status ? { alert: "", status: "保存済み" } : prev;
    case "dirty":
    case "saving":
      return prev.status ? { ...prev, status: "" } : prev;
  }
}
