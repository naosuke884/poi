# poi

A temporary place for memos: users delete sections once they've dealt with them, and the rest delete themselves 30 days after they were written (fixed; no setting).
One Cloudflare Worker serves the Solid SPA and the Hono API, backed by D1 (see README.md).
Operate Cloudflare (local D1, secrets, type generation, …) with `cf`, never wrangler: use the npm script if one exists, otherwise `npx cf` (not on PATH; find commands with `npx cf cli search "<task>"`, docs with `npx cf docs search "<question>"`).
Production deploys and remote migrations belong to the Deploy workflow; don't run `db:migrate:remote` or `cf deploy` yourself.

## Checks

- Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` before committing (CI runs the same). On a fresh clone run `typecheck` first: it generates `.cloudflare/types/index.d.ts`, which `lint` needs.
- `npm run lint:fix` formats and autofixes.

## Dev container

`dev-container/` holds the development environment. Commands in this file and in the skills are written as run inside it, except git and gh: run those on the host (`.git` is read-only in the container).

- The dev server (:5173) runs all the time: `scripts/dev-server.sh status|restart`. Open `http://localhost:5173/`.
- `data/` is a mount of `../data` (outside the repository), so on the host look there, not in `data/`.
- Chromium lives in the `ms-playwright` volume and must match the Playwright version. Two versions live there: e2e's (`npx e2e-web install chromium`) and the project's `playwright-core` (`npx playwright-core install chromium`, for the `verifying-in-app` skill). On "Executable doesn't exist" after an upgrade, run the one for the tool that failed.

## Git hooks

`lefthook.yml` holds the git hooks. `pre-push` runs `scripts/review.sh`, which has an AI review the commits being pushed and stops the push on a bug or a violation of this file.

- Install the hooks once per clone, on the host (where git runs): `node_modules/lefthook-<os>-<arch>/bin/lefthook install`. If `node_modules` was installed for another OS (the dev container's Linux on a macOS host), install lefthook on the host instead (e.g. `brew install lefthook`) and run `lefthook install`. Cloud sessions install them at start (`scripts/cloud-session-start.sh`).
- Agents never skip the hooks: no `--no-verify`, no `LEFTHOOK=0`. If the review cannot run, stop and tell the user; only the user may skip it.

## Branches and merging

main takes direct pushes; there are no pull requests (Dependabot's PRs are the exception and merge themselves after CI).

1. Commit atomically on main, or on a short-lived local branch. One issue or one atomic change per commit.
2. Run the checks.
3. Review your own diff with the `code-review` skill and fix real findings. This replaces PR review, so don't skip it.
4. `git fetch`, `git rebase origin/main`; if the rebase brought in changes, run the checks again. If it brought in changes to `drizzle/` or `package-lock.json`, also do step 5 of the `syncing-main` skill (`npm run db:migrate:local`, `npm install`), even when you work directly on main. Then `git push origin HEAD:main`; the `pre-push` review runs here, so fix what it reports and push again. On a non-fast-forward rejection, rebase and retry.
5. Confirm CI and Deploy ran and succeeded on main for your commit (`gh run list --branch main`); a run cancelled by a later push counts if the later run succeeded. If you broke main, fix forward right away.
6. If you worked on a branch or a worktree, update the local main (the `syncing-main` skill).

- Rebase, not squash or merge commits, so each commit's header and `Fixes HAY-N` survive.
- Rewriting main is allowed only with `git push --force-with-lease`; never `--force` / `-f`. A non-fast-forward rejection in the normal flow still means rebase and retry, not force.
- Don't use `/ship`.

## Conventions

- Don't explain features in text; let the UI/UX convey them. In UI copy, the landing page and help text, prefer a design that makes the behaviour self-evident over a sentence describing it.
- Code comments and UI copy are in Japanese; identifiers are in English.
- Each place records a different thing; don't repeat one in another:
  - Code says **how**: readable on its own through names and structure.
  - Tests say **what**: each test is named after the behaviour it pins down.
  - Commit messages say **why**.
  - Comments say **why not**: the obvious alternative and why it was not taken.
- Commits follow Conventional Commits with a Japanese plain-form subject (`feat(board): セクションの並べ替えを追加する`; header ≤ 100 chars, no trailing `。`), then a blank line and a body explaining why. Reference issues as `Fixes HAY-N` / `Refs HAY-N`. Commits before 2026-10-10 use another format; don't copy them.
- Bug fixes come with a regression test where practical.
- Issues live in Linear (team `HAY`, project `poi`), not GitHub Issues. `#N` in older text means GitHub issues up to #158.

## Topic guides

Read the relevant `.claude/skills/<name>/SKILL.md` before working in its area:

- `route-colocation` — where files go under `src/`.
- `worker-structure` — `worker/` and `shared/`, API endpoints, auth, cron, bindings.
- `d1-schema-changes` — tables and migrations.
- `writing-tests` — which test to write and how to run it.
- `e2e` — browser tests with e2e: agent-driven tests, axe checks and the production build (`npm run test:e2e`, `npm run test:a11y`, `npm run test:production`).
- `verifying-in-app` — running the app and checking a change in a browser.
- `syncing-main` — updating the local main after a push to main.
