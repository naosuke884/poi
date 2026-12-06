# Adding or splitting routes (@solidjs/router)

## The route table: `src/router.tsx`

Routes are not generated from files. `src/router.tsx` holds the whole table (`createRouter({ routes: [...] })`), the root layout (`RootLayout` from `routes/(root)/-components/`) and `App`, which both `main.tsx` and the build-time prerender (`prerender.tsx`) render.

To add a page:
1. Write the page module in its route directory with a **default export** (`export default function XPage()`). Only pages sit directly in a route directory; `check-placement.mjs` flags any other file there.
2. Add a row to `routes` in `src/router.tsx`: `{ path: "/x", component: lazy(() => import("./routes/x/index")) }`.
   Keep `path` a plain string literal (`path: "/x"`): `worker/site/pages.test.ts` reads the paths out of the file with a regex and matches them against `PAGE_PATHS`.
3. Add the path to `shared/site.ts` (`SUB_PAGES` for a public page, `APP_PATHS` for one behind login). The Worker answers 404 for any path not in `PAGE_PATHS`.
4. If the page is prerendered (`PRERENDERED_PAGES` in `shared/site.ts`), give its row `info: { source, preload }` like `/` and `/docs/guide`: `source` is the page's directory (ending in `/`) or file stem, where the prerender collects the page's CSS; `preload` loads the page's chunk before `main.tsx` replaces the prerendered HTML, so no blank frame shows.
   A prerendered page must not call router hooks (`useNavigate`, `useLocation`, ...) while it renders on the server (`isServer`): inside a lazy page they throw there. The build fails when a prerendered page throws (`renderPages` in `src/prerender.tsx`).

`src/router.tsx` is the one file allowed to import from inside every route (the `overrides` entry for it in the `lint` block of `vite.config.ts` turns off `no-restricted-imports` and `poi/no-cross-route-import`). It only wires pages and their data into the table; build the pages' pieces in the routes themselves.

## Directories

- `(name)/` is a route group: a directory for placement only, not part of any URL (the URL is whatever `path` says). Use one in these two cases:
  - To give pieces a home for a page whose URL can't come from a directory name, such as `/` (`(landing)/index.tsx` + `(landing)/-components/`)
  - To share pieces between pages whose URLs have no common prefix (`(docs)/terms.tsx` and `(docs)/privacy.tsx` share `(docs)/-components/`)
- A standalone page with its own pieces becomes `<name>/index.tsx` + `<name>/-components/`. Without pieces, `<name>.tsx` is fine
  (switching from `<name>.tsx` to `<name>/index.tsx` as pieces are added only changes the `import()` in the table)
- Name directories after the URL so the two stay easy to match (`/board` is `board/`, `/docs/guide` is `(docs)/docs/guide.tsx`)

## Keeping the first paint light (code splitting)

Each page is `lazy(() => import(...))`, so it and everything it imports statically go into its own chunk, fetched when the page is first shown. So (issue #110):
- Give each page its own route rather than one route that switches between pages. The landing is `/` (`(landing)/index.tsx`) and the board is `/board` (`board/index.tsx`) (#156), so signed-out visitors never download the board's CodeMirror / Markdown chunk.
- A page's data is fetched by the route's `preload`, which runs alongside the chunk download. The board's `preload: () => void boardQuery()` is why `boardQuery` (`board/-lib/data/board-query.ts`) is imported by `src/router.tsx`, so it sits in the main chunk: if only the board page imported it, the fetch could start only after the board's chunk arrived. The page reads the same `boardQuery()`.
- Don't make the page wait on network work before its chunk can load (such as the session check in a guard); run it inside the data fetch (`getLoginState` in `loadBoardPage`). Decisions that need no network may run at the start of the page (e.g. `/` sending a device with a cached user straight to `/board`).
- `preloadLinks: intentPreload({ data: false })` loads only a page's code on hover / focus of a link, not its data: the board's data is fetched on click, so a board left and reopened within seconds is never served stale.
- Every chunk is precached by the PWA (`globPatterns` in `vite.config.ts`), so lazy pages still work offline; keep them same-origin files (the CSP allows only `script-src 'self'`).
- Check the effect with `npm run build` (chunk sizes) and in the production preview (`verifying-in-app`, "Production build") which chunks each page downloads.
