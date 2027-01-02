// 利用者が書いた URL をそのまま取りに行かないのは、外からは届かない場所 (この Worker 自身、
// 手元で動かしている開発用のサーバ、社内のホストなど) を代わりに叩かせる踏み台になりうるため

const IP_LITERAL_RE = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

export function allowedPreviewUrl(input: string, selfHost: string): URL | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.port !== "") return null;
  if (url.username !== "" || url.password !== "") return null;
  // 末尾のドットを落とさずに比べると、下のどの判定も「localhost.」「poi.example.」をすり抜ける
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (host === "" || !host.includes(".")) return null;
  if (IP_LITERAL_RE.test(host)) return null;
  if (/(^|\.)(localhost|local|internal)$/.test(host)) return null;
  if (host === selfHost.toLowerCase().replace(/\.+$/, "")) return null;
  return url;
}
