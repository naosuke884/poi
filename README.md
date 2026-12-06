# poi

[![CI](https://github.com/naosuke884/poi/actions/workflows/ci.yml/badge.svg)](https://github.com/naosuke884/poi/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**poi** is a temporary place for notes: put down what you'll deal with later, delete it once it's done, and whatever you forget disappears after 30 days.
Sign in with Google at [poinote.app](https://poinote.app/) and start right away.

## Features

- **One-click delete** — once you've dealt with a note, it's gone for good in one click
- **Forgotten sections are deleted after 30 days** — anything you forget to delete is removed 30 days after it was written, so old notes never pile up
- **Structure with Markdown** — even a quick memo is easier to read with a little structure
- **Formatting toolbar** — headings, lists and indent in one tap, handy on a phone
- **Link titles** — a bare URL shows the linked page's title
- **Tags** — register your tags, pick one per section, and filter the board down to one tag
- **Per-section copy and screenshot** — sharing a memo takes one click
- **PWA** — install it like a native app; the last board stays readable offline

## Tech stack

| Layer     | Choice                                                                     |
| --------- | -------------------------------------------------------------------------- |
| Runtime   | [Cloudflare Workers](https://workers.cloudflare.com/) + [D1](https://developers.cloudflare.com/d1/) (SQLite) + Cron Triggers |
| API       | [Hono](https://hono.dev/) with typed RPC client, [Zod](https://zod.dev/) validation |
| Auth      | [Better Auth](https://www.better-auth.com/) (Google OAuth)                  |
| DB        | [Drizzle ORM](https://orm.drizzle.team/) + drizzle-kit migrations           |
| Frontend  | [SolidJS](https://www.solidjs.com/) 2, [@solidjs/router](https://github.com/solidjs/solid-router), plain CSS Modules with design tokens (CSS custom properties), [unified](https://unifiedjs.com/) / [remark](https://github.com/remarkjs/remark) (Markdown), [CodeMirror 6](https://codemirror.net/) (editor) |
| Build     | [Vite+](https://viteplus.dev/) + `@cloudflare/vite-plugin` + `vite-plugin-pwa` |
| Test      | [Vitest](https://vitest.dev/) via Vite+ (+ jsdom)                           |
| Lint      | [Oxlint](https://oxc.rs/) + Oxfmt via `vp check`                            |

## Contributing

Bug reports, feature ideas and pull requests are welcome.

## License

[MIT](./LICENSE) © Hayashi Naoki
