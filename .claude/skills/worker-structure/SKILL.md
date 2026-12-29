---
name: worker-structure
description: How poi's backend (worker/, a Hono app on a Cloudflare Worker) and shared/ are laid out, and how to add to them — the auth/ and board/ contexts, mounting routes in worker/index.ts, requireAuth, zod validation, the { error } response shape, the Hono RPC client in src/lib/api.ts, pure logic split out of routes, the Cron scheduled handler, Env bindings and secrets, and the @worker / @shared import rules. Use when adding or changing an API endpoint under /api, creating, moving, or renaming files in worker/ or shared/, touching auth middleware or sessions, adding a cron job, binding, or secret, or deciding whether code belongs in shared/ — even if "worker" is not mentioned (e.g. "add an endpoint", "the server should reject X", "store a new user setting"). Where frontend files go inside src/ is route-colocation's job; DB table / column / migration changes are covered by d1-schema-changes.
---

# Worker structure

`worker/` is one Hono app deployed as a Cloudflare Worker (`cloudflare.config.ts` `entrypoint: "./worker/index.ts"`).
It is split into **contexts**, one directory per domain, each owning its routes, schema, and logic.
Only the glue that wires contexts together sits at the root.

This way a context can be read, tested, and deleted as a unit, and the root stays a short table of contents.

```
worker/
  index.ts      app wiring: authMiddleware, /api/auth/*, route mounting, notFound, scheduled, ApiType
  rate-limit.ts rateLimit middleware over the Workers Rate Limiting bindings (cloudflare.config.ts bindings.rateLimit), applied in index.ts
  validate.ts   validate(target, schema): the zod validator that every context's routes use (400 { error, issues })
  db.ts         createDb / Db / merged schema (every context's schema.ts spread into one)
  types.ts      AppEnv (Bindings: Env, Variables: auth / user / session)
  env.d.ts      secret types merged into the generated Env
  auth/         Better Auth: createAuth, authMiddleware / requireAuth, sweep (cron: expired sessions / verifications), schema.ts (generated)
  board/        the board: routes (board + tags), board-sync (pure diffing), sweep (cron), schema.ts,
                tag-icon (asks Jev at typesafe.ai to pick a tag's icon from its name; optional secret TYPESAFE_API_KEY,
                falls back to "other" without it or on any failure; sends only the name, never logs it; caches each
                answer in the shared `tag_icon` table by trimmed lowercase name, but never a failure's fallback;
                every tag list a route returns goes through withBrandIcons, which shows the TAG_BRAND_ICONS logo
                for a matching name whatever icon the row holds;
                on the dev server the `JEV_MOCK` binding makes routes pass jev-mock's local fake instead, so dev never
                calls the real service and needs no key)
  link-preview/ POST /api/link-preview: fetch a linked page's title server-side (url-guard, bounded fetch, parse); stores nothing
  site/         page requests that are not static assets (/terms, unknown paths): index.html with 200 / 404, redirects
shared/         code used by both src and worker (constants, limits, pure helpers such as in-app-browser)
```

## Which context

| It is about | Put it in |
|---|---|
| Sign-in, sessions, users, accounts, Better Auth config / plugins | `auth/` |
| The board, its sections (`memo` rows), revision, registered tags | `board/` |
| A new domain with its own tables and endpoints | a new `worker/<context>/` with the same file shape (`routes.ts`, `schema.ts`, pure `*.ts` + tests) |
| Wiring every context needs (`AppEnv`, `createDb`, mounting) | worker root |

- Keep the root thin. Anything specific to one domain goes in its context, even when only `index.ts` calls it (e.g. `sweepExpiredMemos` lives in `board/sweep.ts`, not in `index.ts`).
- Dependencies point one way: `board/` may import `auth/` (`requireAuth`, the `user` table for FKs); `auth/` never imports another context. Root files may import any context.
- `auth/schema.ts` is overwritten by `npm run auth:schema` (Better Auth CLI, via `better-auth.config.ts`). Never hand-edit it or add app tables there; that is why app tables live in each context's `schema.ts`.
- A new context's `schema.ts` must also be spread into `schema` in `db.ts` and listed in `drizzle.config.ts`. The rest of the schema work (migrations etc.) is in the `d1-schema-changes` skill.
- Name contexts after the domain, not the layer (history: `memo/` → `app/` → `board/`; `app` said nothing).

## Adding an endpoint

1. Define it in the context's `routes.ts` as a Hono sub-app built with **one method chain**:

   ```ts
   export const fooRoutes = new Hono<AppEnv>()
     .use(requireAuth)
     .get("/", async (c) => { ... })
     .put("/", validate("json", putFooSchema), async (c) => { ... });
   ```

   Chaining (not separate `app.get(...)` statements) is what lets Hono RPC infer the routes' types for the client.
2. Mount it in `worker/index.ts` on the `api` chain: `new Hono<AppEnv>().route("/board", boardRoutes).route("/tags", tagRoutes)`.
   Mounting on `api` (not `app`) is what puts it into `ApiType`, which the frontend client is typed from.
3. Call it from src via `api` in `src/lib/api.ts` (`hc<ApiType>("/api")`): `api.foo.$get()`, `api.foo.$put({ json })`.
   Derive response types with `InferResponseType<typeof api.foo.$get, 200>` instead of redeclaring them (see `BoardSection` in `src/routes/board/-lib/data/board.ts`).
   An endpoint the browser opens directly (a download link `<a href="/api/...">`) needs `target="_self"` on the link (`download` or `rel="external"` also work): the SPA's router (@solidjs/router) takes over every same-origin `<a>` click and would look for an `/api/...` page instead of sending the request.

### Auth

- `authMiddleware` runs on every `/api/*`: it builds a per-request Better Auth instance and sets `auth`, `user`, `session` (null when signed out). For `/api/auth/*` it skips the session lookup, because those requests only go to Better Auth's handler and the DB read would be wasted.
- Sign-out / account deletion clear the session cookies with Better Auth's own Set-Cookie (`multiSession` expires every account's cookie on sign-out); the client's `clearOfflineCaches` removes the cached board and user. There is no `Clear-Site-Data` (dropped as a redundant third layer that Safari ignores); if you add one, never include `"storage"` or `"cache"`: they would delete the Service Worker and its precache, so the PWA could no longer start offline.
- Google's access / refresh / id tokens are never stored: `databaseHooks.account` in `auth/index.ts` nulls them on create and on every sign-in update (HAY-37). The app does not call Google APIs; if it ever needs to, that is a decision to revisit (e.g. `encryptOAuthTokens`), not a hook to delete quietly.
- Put `.use(requireAuth)` first in any chain that needs a signed-in user. It returns `401 { error: "Unauthorized" }` and narrows `c.get("user")` to non-null through `AuthedEnv`, so do not add `if (!user)` checks or `!` after it.
- Take the user id from `c.get("user").id`, never from the request body. When the body carries a user id (as PUT /api/board does), it is only a check against the session (`409 UserMismatch`), not the identity.

### Validation and responses

- Validate input with zod through the `validate(target, schema)` wrapper in `worker/validate.ts` (wraps `@hono/zod-validator`) and read it with `c.req.valid("json")`.
  It turns failures into `400 { error: "Bad Request", issues }`. Keep it a generic function: a pre-typed hook constant collapses the RPC type to `{}`.
  It lives at the worker root because several contexts (`board/`, `link-preview/`) use it; contexts never import it from each other.
- Limits and choices the UI must also know (`BOARD_MAX_LENGTH`, `MEMO_TTL_DAYS`, ...) come from `@shared/constants`, so client-side checks and server validation cannot drift.
- Return JSON via `c.json(...)`. Errors are always `{ error: "<Code>" }` with a status: `400 Bad Request`, `401 Unauthorized`, `404 Not Found` (unknown `/api/*`, from `app.notFound`), `413 PayloadTooLarge` (body over 1MiB, from `bodyLimit` in `worker/index.ts`), `429 TooManyRequests` (over a rate limit, from `rateLimit` in `worker/rate-limit.ts`), `500 Internal Server Error` (an unexpected exception, from `app.onError`, which also `console.error`s it; don't catch just to return 500 yourself), `409` / `404` with a machine-readable code (`Stale`, `UserMismatch`, `TooManyTags`, `TagExists`, `TagNotFound`) that the client branches on (see `putBoard` in `src/routes/board/-lib/sections/use-board-autosave.ts`, `send` in `src/routes/board/-lib/data/tags.ts`). Pick a new PascalCase code for a new conflict rather than reusing one with different meaning.
- Group writes that must succeed together in one `db.batch([...])` (D1 runs a batch as one transaction). Mind D1's limit of 100 bound parameters per statement; `PUT /api/board` binds rows as one JSON array and expands it with `json_each` for that reason.

## Keep logic pure and testable

Routes should read, call pure functions, and write. Put decisions and transformations that don't need the DB (diffing, joining, formatting, validation beyond zod) in their own module in the same context — or in `shared/` if src needs them too — taking plain data and returning a result, and give that module a unit test next to it.
Do this even for a few lines: a route test alone can't pin edge cases cheaply, and inline logic tends to be copied when the frontend needs the same thing.

- Example: `board/board-sync.ts` `planBoardSync(existing, sections, expiredCreatedAt, newId?)` decides updates / inserts / deletes; `routes.ts` only turns the plan into a batch. Inject nondeterminism (`newId`, `now`) as parameters so tests can pin it.
- Tests sit next to the file as `<name>.test.ts` (vitest includes `worker/**/*.test.ts`, node environment).
  - Pure modules: plain unit tests (`board-sync.test.ts`, `shared/in-app-browser.test.ts`).
  - Routes: mount the sub-app in a test Hono app with a middleware that sets a fixed `user` / `session`, and call `app.request(path, init, { DB: db })` with the `db` fixture from `worker/d1-test.ts` — a fresh local D1 (`getPlatformProxy`, `drizzle/` migrations applied) per test (`board/routes.test.ts`). This hits the real SQLite limits, which mocks would hide.
  - Wiring in `index.ts` (what the whole app does to a response, e.g. security headers): call `worker.fetch(request, env)` from `index.test.ts` with test secrets and a signed session cookie on the same per-test D1, so Better Auth's real handler runs.
  - How to write these tests (fixtures, concurrency, what to assert) is in the `writing-tests` skill.

## Security headers

Two places set them, because Cloudflare serves static assets without running the Worker:

| Responses | Where | What |
|---|---|---|
| `/api/*` (everything in `runWorkerFirst`) | `app.use("/api/*", secureHeaders(...))` in `worker/index.ts`, before `authMiddleware` so 401s, 404s and Better Auth's handler get it too | Hono defaults (nosniff, `Referrer-Policy: no-referrer`, COOP / CORP same-origin, ...) with `X-Frame-Options: DENY`; HSTS turned off (`strictTransportSecurity: false`). No CSP (JSON only). |
| Everything else (`index.html`, `/assets/*`, `sw.js`, images, video, and the pages `site/pages.ts` serves, which pass on the headers of the `ASSETS.fetch("/")` response) | `public/_headers` (Vite copies it to the build's assets; Cloudflare's asset server applies it and never serves the file) | `Content-Security-Policy` (enforced), `X-Frame-Options: DENY`, nosniff, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` |

- Keep `X-Frame-Options` identical in both (a test in `worker/index.test.ts` compares them). HSTS is set by the Cloudflare zone (SSL/TLS → Edge Certificates, which also overrides any HSTS the Worker or `_headers` would send), so neither sets it; change its max-age there.
- The CSP is `script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`, enforced since HAY-36: the browser blocks a violating script / object / base / frame / form and logs it to the console (there is no report endpoint). No `style-src` (HAY-171 dropped `style-src 'self'`: CodeMirror's style-mod injects `<style>` elements, which it would block, and patching style-mod was not worth it) and no `default-src` (images from Google avatars, same-origin fetches and media are not restricted). `base-uri` is `'self'`, not `'none'`, because modern-screenshot (「画像にする」) sets a same-origin `<base>` to resolve fonts in CSS. `X-Frame-Options: DENY` stays for browsers that ignore `frame-ancestors`.
- Before changing the CSP (or adding something it might block), verify against the built app: **`npm run dev` (Vite) does not apply `_headers`**, only `vp preview` on the build does:
  ```sh
  npm run build
  npx vp preview --port 4173 --strictPort   # the build in local workerd, the dev server's local D1
  curl -sI http://localhost:4173/ | grep -i content-security
  ```
  Then drive the pages with headless Chromium (`verifying-in-app`, seed the session with `--origin http://localhost:4173`) and look for `securitypolicyviolation` events / CSP console messages. Stop it afterwards.
- A new header for `/api/*` goes in the `secureHeaders` options; for pages, in `_headers`. Don't set page headers from the Worker: `/` and other assets never reach it.

## Pages (`site/`)

`cloudflare.config.ts` has `notFoundHandling: "none"`, so a path with no static asset (`/terms`, `/privacy`, `/nope`, `/login`) reaches the Worker, and `app.notFound` hands non-`/api` paths to `servePage` (`site/pages.ts`).
It returns index.html with 200 for `PAGE_PATHS` (`shared/site.ts`), `/sitemap.xml` built from `PAGE_PATHS` (`site/sitemap.ts`), 301 for `PAGE_REDIRECTS` and trailing slashes, a bare 404 for paths with an extension, and index.html with 404 for anything else (no soft 404s). `/` itself is a static asset and never reaches the Worker.
When adding a route under `src/routes`, add its path to `PAGE_PATHS` (the sitemap follows), or to `PAGE_REDIRECTS` if it only redirects; `site/pages.test.ts` fails otherwise.

## Scheduled work (Cron)

- Crons are declared in `cloudflare.config.ts` `triggers` (currently `triggers.scheduled({ schedule: "0 * * * *" })`) and all go to the one `scheduled` handler in `worker/index.ts`.
- Keep the handler a thin adapter: build the db with `createDb(env.DB)`, pass `new Date(controller.scheduledTime)`, call the context functions (`sweepExpiredMemos` in `board/sweep.ts`, `deleteExpiredAuthRecords` in `auth/sweep.ts`) as separate jobs so one failing does not skip the others, `console.log` each result, and `console.error` + rethrow on failure so Cron Events shows it (Workers Logs via `observability`). The function takes `db` and `now` so tests and other callers can reuse it.
- A job with its own schedule (e.g. "once a day") gets its own `triggers.scheduled(...)` entry; don't fold it into the hourly sweep — that silently changes the frequency the user asked for and mixes two jobs' logs. Branch on `controller.cron` in the handler (constants for each expression, `console.warn` on an unknown one), and put the job's function in the context that owns the table (sessions → `auth/`) with a D1-backed test next to it, like `board/sweep.ts`.
- Run it locally against the dev server (`npm run dev`), as in the comment above `scheduled`:
  ```sh
  curl -X POST "http://localhost:5173/cdn-cgi/local/explorer/api/local/scheduled?worker=poi" \
    -H "Content-Type: application/json" -d '{"cron":"0 * * * *"}'   # {"success":true,...}; the handler's log line appears in the dev server's output
  ```

## Env, bindings, secrets

- `Env` is generated into `.cloudflare/types/index.d.ts` by `cf workers types` from `cloudflare.config.ts` `worker.env` (git-ignored; `npm run typecheck`, `npm run cf-typegen` and the dev server regenerate it). After adding a binding, rerun it instead of typing the binding by hand.
- Declare a secret as `NAME: bindings.secret()` in `cloudflare.config.ts` `worker.env`: only declared secrets reach the Worker from `.dev.vars`, and a deploy stops if production lacks one. A required one goes with the others (its type is generated); an optional one goes in the `mode === "development"` spread, so the build (and the deploy) does not require it, and its type goes in `worker/env.d.ts` (a production-only one such as `TYPESAFE_API_KEY` is not declared at all, so `.dev.vars` cannot pass it to dev). The same spread holds dev-only plain values such as `JEV_MOCK: bindings.json(true)`: branch on those through `c.env`, not on `import.meta.env` or on a missing secret. Set every secret in production with `npx cf workers secrets update <NAME> --worker poi`; one the dev server uses also goes in `.dev.vars.example` and your `.dev.vars` (plain values like `JEV_MOCK` go in neither). Also add a dummy value to the `Env` literal in `better-auth.config.ts` (a required secret missing there fails `npm run typecheck`).
- Rate limits are `bindings.rateLimit(...)` in `cloudflare.config.ts` (no dashboard setup; `namespace` is any account-unique integer, `period` is 10 or 60 s), applied with `rateLimit(...)` in `worker/index.ts`: `/api/auth/*` per IP (`cf-connecting-ip`, before `authMiddleware`; only writes and the OAuth callback, never `get-session` and other GETs, which every page load and tab focus sends), `PUT /api/board`, `POST` / `PATCH` / `DELETE /api/tags` and `POST /api/link-preview` per user (after it). A new write endpoint gets its own binding and `app.on(...)` line there. `index.test.ts` passes fake limiters in its `Env`; add one there for a new binding.
- Access bindings only through `c.env` (routes) or the handler's `env` (scheduled); there is no global env.

## Imports

| From | May import | How |
|---|---|---|
| worker | worker files | relative paths (`../db`, `./schema`); `@worker` is not mapped in `tsconfig.worker.json` |
| worker | shared | `@shared/...` |
| src | worker | **types only**: `import type { ApiType } from "@worker/index"` in `src/lib/api.ts` |
| src | shared | `@shared/...` |
| shared | src / worker | never (Oxlint `no-restricted-imports` override on `shared/**` in `vite.config.ts`) |

- Values from worker must not reach src: a value import would bundle Worker code (Drizzle, Better Auth) into the browser. Nothing lints this; `import type` is the guard, so keep it.
  If src needs a worker value (a constant, a limit, a pure function), move it to `shared/` instead.
- `shared/` is its own TS project (`tsconfig.shared.json`, `lib: ES2023`, no DOM or Workers types), so code there must run in both runtimes. Keep it free of `c.env`, D1, `window`, etc.; typecheck fails if you use them.
- Nothing prevents worker from importing src; don't. The one exception is `worker/board/concurrent-saves.test.ts`, which drives the real board routes with the client's save and merge functions. It is excluded from `tsconfig.worker.json`, typechecked by `tsconfig.worker-src-test.json`, and exempted from the import lint rules in `vite.config.ts`.

## After changing worker/ or shared/

1. If you renamed or moved a file, `grep -rn "<old path or name>" src worker shared *.ts` — comments across the repo cite worker paths (e.g. `worker/board/routes.ts` in `shared/constants.ts`), and `drizzle.config.ts` lists schema files.
2. Make `npm run typecheck && npm run lint && npm test && npm run build` pass. `typecheck` also checks src against the new `ApiType`, so a changed response shape surfaces there.
