#!/usr/bin/env node
//   node .claude/skills/route-colocation/scripts/check-placement.mjs            check everything
//   node .claude/skills/route-colocation/scripts/check-placement.mjs <file>...  explain those files' users and placement
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const rel = (p) => relative(ROOT, p).split("\\").join("/");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(rel(p));
  }
  return out;
}

const SKIP = new Set(["src/vite-env.d.ts"]);
const ROUTER = "src/router.tsx";
const srcFiles = walk(join(ROOT, "src")).filter((f) => /\.(tsx?|css)$/.test(f) && !SKIP.has(f));
const isTest = (f) => /(\.test|-test)\.tsx?$/.test(f);
const isCode = (f) => /\.tsx?$/.test(f);

const EXTS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
function resolveSpec(from, spec) {
  let base;
  if (spec.startsWith("./") || spec.startsWith("../")) base = posix.join(posix.dirname(from), spec);
  else if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else return undefined;
  for (const ext of EXTS) {
    const p = base + ext;
    if (existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isFile()) return p;
  }
  return null;
}

const IMPORT_RE = [
  { re: /\bfrom\s*["']([^"']+)["']/g, kind: "import" },
  { re: /^\s*import\s*["']([^"']+)["']/gm, kind: "import" },
  { re: /\bimport\(\s*["']([^"']+)["']\s*\)/g, kind: "import()" },
  { re: /\bvi\.mock\(\s*["']([^"']+)["']/g, kind: "vi.mock" },
];

const importers = new Map();
const unresolved = [];
for (const f of srcFiles.filter(isCode)) {
  const text = readFileSync(join(ROOT, f), "utf8");
  for (const { re, kind } of IMPORT_RE) {
    for (const m of text.matchAll(re)) {
      const target = resolveSpec(f, m[1]);
      if (target === undefined) continue;
      if (target === null) {
        unresolved.push(`${f}: ${kind}("${m[1]}")`);
        continue;
      }
      if (kind === "vi.mock") continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(f);
    }
  }
}

const isRouteFile = (f) => {
  if (!f.startsWith("src/routes/") || !isCode(f) || isTest(f)) return false;
  if (f.split("/").some((s) => s.startsWith("-"))) return false;
  return true;
};

function userPlace(f) {
  if (f.startsWith("src/components/") || f.startsWith("src/lib/")) return { kind: "shared" };
  if (f.startsWith("src/routes/")) {
    const segs = f.split("/");
    const dash = segs.findIndex((s) => s.startsWith("-"));
    if (dash >= 0) return { kind: "route", dir: segs.slice(0, dash).join("/") };
    const name = segs.at(-1).replace(/\.tsx?$/, "");
    const dir = segs.slice(0, -1).join("/");
    return { kind: "route", dir: name === "index" ? dir : `${dir}/${name}` };
  }
  return { kind: "entry" };
}

function homeOf(f) {
  if (f.startsWith("src/components/")) return { kind: "shared", sub: "components" };
  if (f.startsWith("src/lib/")) return { kind: "shared", sub: "lib" };
  if (f.startsWith("src/routes/")) {
    const segs = f.split("/");
    const dash = segs.findIndex((s) => s === "-components" || s === "-lib");
    if (dash < 0) return null;
    return { kind: "route", dir: segs.slice(0, dash).join("/"), sub: segs[dash].slice(1) };
  }
  if (!f.slice(4).includes("/")) return { kind: "entry" };
  return null;
}

function commonDir(dirs) {
  const parts = dirs.map((d) => d.split("/"));
  const out = [];
  for (let i = 0; parts.every((p) => i < p.length && p[i] === parts[0][i]); i++)
    out.push(parts[0][i]);
  return out.join("/");
}

// ルートの表を別の使う側として数えないのは、表がすべてのルートの部品をそれぞれのルートにつなぐので、
// 数えるとそれらがすべて src/components / src/lib へ追い出されるため
function userPlaceFor(u, f) {
  const home = homeOf(f);
  if (u === ROUTER && home?.kind === "route") return { kind: "route", dir: home.dir };
  return userPlace(u);
}

function expectedPlace(users, f) {
  const places = users.map((u) => userPlaceFor(u, f));
  if (places.some((p) => p.kind === "shared")) return { kind: "shared" };
  const routes = places.filter((p) => p.kind === "route");
  if (routes.length === 0) return { kind: "entry" };
  if (routes.length < places.length) return { kind: "shared" };
  const dir = commonDir(routes.map((p) => p.dir));
  if (dir === "src/routes" || !dir.startsWith("src/routes/")) return { kind: "shared" };
  return { kind: "route", dir };
}

const describe = (p, sub) =>
  p.kind === "shared"
    ? `src/${sub ?? "components or lib"}/`
    : p.kind === "entry"
      ? "directly under src/"
      : `${p.dir}/-${sub ?? "components or -lib"}/`;

const samePlace = (a, b) => a.kind === b.kind && (a.kind !== "route" || a.dir === b.dir);

const SHARED_BY_DESIGN = new Set([
  "src/lib/api.ts",
  "src/components/Tooltip.tsx",
  "src/lib/use-media-query.ts",
]);

function check(f) {
  const home = homeOf(f);
  const all = [...(importers.get(f) ?? [])];
  const users = all.filter((u) => !isTest(u));
  if (!home || isTest(f) || isRouteFile(f)) return { f, users, skip: true };
  if (f.endsWith(".css")) {
    const bad = users.filter((u) => posix.dirname(u) !== posix.dirname(f));
    return {
      f,
      users,
      problem: bad.length ? `in a different folder from its users (${bad.join(", ")})` : null,
    };
  }
  if (users.length === 0) {
    if (home.kind === "entry") return { f, users, skip: true };
    return {
      f,
      users,
      problem: all.length ? "used only from tests" : "not imported anywhere",
    };
  }
  const want = expectedPlace(users, f);
  if (samePlace(home, want) || (SHARED_BY_DESIGN.has(f) && home.kind === "shared")) {
    return { f, users };
  }
  return {
    f,
    users,
    problem: `belongs in ${describe(want, home.sub)} (currently ${describe(home, home.sub)})`,
  };
}

const args = process.argv.slice(2);
if (args.length > 0) {
  for (const a of args) {
    const f = rel(resolve(a));
    if (!srcFiles.includes(f)) {
      console.log(`${f}: not a file checked under src/`);
      continue;
    }
    const r = check(f);
    console.log(f);
    console.log(r.users.length ? "  users:" : "  users: none");
    for (const u of r.users)
      console.log(
        `    ${u}  (${describe(userPlaceFor(u, f)).replace(/-components or -lib\/$/, "")})`,
      );
    if (r.users.length)
      console.log(`  belongs in: ${describe(expectedPlace(r.users, f), homeOf(f)?.sub)}`);
    console.log(`  verdict: ${r.skip ? "not checked (page / test / entry)" : (r.problem ?? "OK")}`);
  }
  process.exit(0);
}

const problems = { placement: [], stray: [], unresolved, stale: [] };

for (const f of srcFiles) {
  const r = check(f);
  if (r.problem) problems.placement.push(`${f}: ${r.problem}`);
}

for (const f of srcFiles.filter(isRouteFile)) {
  const text = readFileSync(join(ROOT, f), "utf8");
  const isPage = importers.get(f)?.has(ROUTER) && /^export default\b/m.test(text);
  if (!isPage)
    problems.stray.push(
      `${f}: not a page (a default export imported by ${ROUTER}) outside -components / -lib`,
    );
}

const TEXT_ROOTS = ["src", "worker", "shared"].filter((d) => existsSync(join(ROOT, d)));
const textFiles = [
  ...TEXT_ROOTS.flatMap((d) => walk(join(ROOT, d))),
  ...readdirSync(ROOT).filter(
    (n) => /\.(ts|mts|js|mjs|json|jsonc)$/.test(n) && !n.includes("lock"),
  ),
].filter((f) => /\.(tsx?|mts|m?js|jsonc?|css)$/.test(f) && !SKIP.has(f));
const PATH_RE = /(?<![\w@/.-])(?:src\/[\w()$./-]*[\w)]|\([\w-]+\)\/[\w()$./-]*\.(?:tsx?|css)\b)/g;
for (const f of textFiles) {
  const lines = readFileSync(join(ROOT, f), "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const m of line.matchAll(PATH_RE)) {
      let p = m[0];
      const count = (s, c) => s.split(c).length - 1;
      while (/[.)]$/.test(p) && (p.endsWith(".") || count(p, ")") > count(p, "(")))
        p = p.slice(0, -1);
      if (p.includes("*")) continue;
      if (p.startsWith("(")) p = `src/routes/${p}`;
      const candidates = [p, ...EXTS.slice(1).map((e) => p + e)];
      if (!candidates.some((c) => existsSync(join(ROOT, c))))
        problems.stale.push(`${f}:${i + 1}: ${p}`);
    }
  });
}

/** @type {[string, string[]][]} */
const sections = [
  ["Placement does not match users", problems.placement],
  ["Pieces directly in a route directory (only pages go there)", problems.stray],
  ["Unresolved import / import() / vi.mock", problems.unresolved],
  ["Paths that do not exist (in comments etc.)", problems.stale],
];
let count = 0;
for (const [title, list] of sections) {
  if (list.length === 0) continue;
  count += list.length;
  console.log(`## ${title}`);
  for (const l of list) console.log(`- ${l}`);
  console.log();
}
if (count === 0) console.log("No problems found");
process.exit(count === 0 ? 0 : 1);
