# poi

A temporary place for memos: users delete sections once they've dealt with them, and any left over delete themselves 30 days after they were written (a fixed period; there is no setting).
One Cloudflare Worker serves both the React SPA and the Hono API, backed by D1. See README.md for the stack.

## Layout

- `src/` — frontend (React 19, TanStack Router, CSS Modules, CodeMirror 6). Files are colocated along routes.
- `worker/` — backend (Hono on a Cloudflare Worker): `auth/` (Better Auth), `board/` (sections, tags, cron), `link-preview/` (link titles fetched server-side) and `site/` (page responses). See the `worker-structure` skill.
- `shared/` — constants and pure helpers used by both sides (import as `@shared/...`).
- `drizzle/` — generated D1 migrations.
- `e2e/` — Playwright (`npm run test:a11y`); `tests/` — e2e (`npm run test:e2e`).

## Commands

- `npm run dev` — Vite+ (`vp dev`) + Worker dev server on :5173 with local D1 (`scripts/dev-server.sh start` keeps it running).
- `npm test` / `npm run typecheck` / `npm run lint` / `npm run build` — run all four before committing (CI runs the same). `typecheck` generates `worker-configuration.d.ts` (`wrangler types`), which `lint` needs on a fresh clone.
- `npm run lint` is `vp check`: Oxfmt format check, Oxlint (rules and the `poi/` plugin in `lint-plugins/`) and a type check; config is the `fmt` / `lint` blocks in `vite.config.ts`.
- `npm run lint:fix` — `vp check --fix`: format and autofix.
- `npm run test:a11y` — Playwright e2e (`e2e/`; CI job `a11y`): axe accessibility check of the rendered pages on its own dev server (:5174), and a save-and-reload check of the board under the enforced CSP on a production build (`vp preview` on :4174; `public/_headers` is not applied by `vp dev`).
- `npm run test:e2e` — e2e (tester-army/e2e; `tests/*.e2e.ts`, config `e2e.config.ts`, CI job `e2e`): `agent.act` / `agent.assert`
  drive the board from natural-language goals on its own dev server (:5175). AI steps run on the local Claude Code login
  (`@e2e-dev/acp`), so tests that use them carry the tag `agent` and CI runs `-- --exclude-tag agent`. See the `e2e` skill.
- `npm run lint:jev` — jev-lint: asks a model whether names, comments and test names match the code (config `.jev-lint.yaml`). Sends the code to the typesafe.ai API and needs `TYPESAFE_API_KEY`; add `-- --dry-run` to see the cost without sending. Findings are candidates to judge, not verdicts; not part of CI.

## Branches and merging

main is protected: every change lands through a pull request, and nobody can push to main directly (admins included, emergencies included).

1. Branch from the latest `origin/main` (`git switch -c <type>/<topic> origin/main`, then `git branch --unset-upstream` so a bare `git push` cannot target main). Keep the branch short-lived: one issue or one atomic change.
2. Commit (see Conventions), run the four checks, `git push -u origin HEAD`, and open the PR with `gh pr create --fill`.
3. Review your own diff before merging (e.g. the `code-review` skill at its default level) and push the fixes.
4. When the review is done, run `gh pr merge --auto --rebase`. GitHub merges once the required checks pass. Don't turn on auto-merge when opening the PR: CI could pass before the review and merge it unreviewed.
5. Wait for the merge (`gh pr checks --watch`, then `gh pr view --json state`), then check that CI and Deploy ran on main.
6. Update the local main so the dev server serves the merged change (the `syncing-main` skill).

- Rebase, not squash: each commit lands on main as written, so the Conventional Commits header and `Fixes HAY-N` survive.
- Turn on auto-merge from the session's `gh` login, not from a workflow's `GITHUB_TOKEN`: a merge made with `GITHUB_TOKEN` does not trigger CI or Deploy on main.
- Parallel agents each work on their own branch and PR; rebase onto `origin/main` and force-push the branch (`--force-with-lease`) when it falls behind.
- PRs from Cursor are not auto-merged; review them and leave the merge to the user.
- Don't use `/ship`: only the user can start it, and it never merges.

## Conventions

- Code comments and UI copy are in Japanese; identifiers are in English.
- Each place records a different thing, so don't repeat one in another:
  - Code says **how**: make it readable on its own (names, structure) rather than narrating it in comments.
  - Tests say **what**: name each test after the behaviour it pins down, so the list of names reads as the spec.
  - Commit messages say **why**: the reason for the change, which the diff cannot show.
  - Code comments say **why not**: the obvious alternative and why it was not taken (a constraint, a bug it would cause, an issue number).
- Commit messages follow Conventional Commits with a Japanese subject (identifiers stay as they are):
  `type(scope): subject` where type is one of `feat` / `fix` / `docs` / `refactor` / `test` / `chore` / `ci` /
  `build` / `perf` / `style` / `revert`, scope is optional (e.g. `board`, `auth`), and the subject is a plain-form
  sentence saying what the commit does (header ≤ 100 chars, no trailing `。` or `.`,
  e.g. `feat(board): セクションの並べ替えを追加する`). Then a blank line and a body explaining why.
  Reference issues with Linear IDs: `Fixes HAY-N` (moves it to Done) / `Refs HAY-N`. commitlint checks the shape (`commitlint.config.js`,
  `@commitlint/config-conventional`, via a husky hook and CI), not the language or wording.
  Commits before 2026-10-10 don't use this format; don't copy them.
- Bug fixes come with a regression test where practical.
- Issues live in Linear (team `HAY`, project `poi`; use the Linear MCP), not GitHub Issues. `#N` in older commits,
  comments and skills refers to GitHub issues up to #158, which stay readable on GitHub.

## Topic guides

Detailed guides live in `.claude/skills/<name>/SKILL.md`. Read the relevant one before working in its area:

- `route-colocation` — where files go under `src/`.
- `poi-ui-conventions` — look, shared UI pieces, Japanese copy style, accessibility and mobile rules.
- `worker-structure` — layout of `worker/` and `shared/`, adding API endpoints, auth, cron, bindings.
- `d1-schema-changes` — changing tables and writing migrations.
- `writing-tests` — Vitest setup, which kind of test to write, how to run them.
- `verifying-in-app` — launching the app and checking a change in a real browser.
- `syncing-main` — updating the local main (and the dev server) after a PR merges.
