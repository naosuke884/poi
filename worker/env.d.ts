// `cf workers types` が cloudflare.config.ts から生成する Env に、そこに書かない任意のシークレットの型をマージする
// (書かない理由は cloudflare.config.ts の env のコメント)。
interface Env {
  /** 省略時はリクエストの origin を使う */
  BETTER_AUTH_URL?: string;
  /** タグのアイコンを選ぶ Jev (typesafe.ai) のキー。無ければ、どのタグも決まったアイコンになる */
  TYPESAFE_API_KEY?: string;
  /** dev server でだけ true。タグのアイコンを Jev ではなく手元のモックに選ばせる */
  JEV_MOCK?: boolean;
}
