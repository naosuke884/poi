import { readJson, removeItem, writeJson } from "@/lib/local-storage";

// メールアドレスを置かないのは、オフラインのヘッダー表示には名前とアイコンで足り、端末に残す個人情報を減らすため (issue #116)

// ここだけでキーを変えないのは、public/boot.js も同じキーを見るため
const KEY = "poi:session:v1";

export type CachedUser = {
  id: string;
  name: string;
  image: string | null;
};

const toCachedUser = (user: { id: string; name: string; image?: string | null }): CachedUser => ({
  id: user.id,
  name: user.name,
  image: user.image ?? null,
});

export function readCachedUser(): CachedUser | null {
  const user = readJson<CachedUser & { email?: unknown }>(KEY);
  if (!user || typeof user.id !== "string") return null;
  if ("email" in user) writeCachedUser(user);
  return toCachedUser(user);
}

export function writeCachedUser(user: { id: string; name: string; image?: string | null }): void {
  writeJson(KEY, toCachedUser(user));
}

export function clearCachedUser(): void {
  removeItem(KEY);
}
