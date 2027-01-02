export class OfflineError extends Error {
  constructor(message = "オフラインです") {
    super(message);
    this.name = "OfflineError";
  }
}

export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function isNetworkError(e: unknown): boolean {
  if (e instanceof OfflineError) return true;
  if (isOffline()) return true;
  return e instanceof TypeError;
}

export async function fetchOrOffline<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (e) {
    if (isNetworkError(e)) throw new OfflineError();
    throw e;
  }
}
