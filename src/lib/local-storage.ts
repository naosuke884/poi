// try/catch を省かないのは、Safari のプライベートモードや容量超過で例外が出るため

export function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function removeItem(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function keysWithPrefix(prefix: string): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

export function removeByPrefix(prefix: string): void {
  for (const key of keysWithPrefix(prefix)) removeItem(key);
}
