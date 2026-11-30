# poi

A temporary place for memos: users delete sections once they've dealt with them, and the rest delete themselves 30 days after they were written (fixed; no setting).
One Cloudflare Worker serves the React SPA and the Hono API, backed by D1 (see README.md).

## Checks

- Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` before committing (CI runs the same). On a fresh clone run `typecheck` first: it generates `worker-configuration.d.ts`, which `lint` needs.
- `npm run lint:fix` formats and autofixes. `npm run lint:jev` sends code to an external API and is not part of CI; treat its findings as candidates.

## Branches and merging

main is protected: every change lands through a pull request (no direct pushes, admins and emergencies included).

1. `git switch -c <type>/<topic> origin/main`, then `git branch --unset-upstream`. One issue or one atomic change per branch.
2. Commit, run the checks, `git push -u origin HEAD`, `gh pr create --fill`.
3. Review your own diff (e.g. the `code-review` skill) and push the fixes.
4. Only then `gh pr merge --auto --rebase`, from the session's `gh` login (a merge by a workflow's `GITHUB_TOKEN` does not trigger CI or Deploy on main). Never enable auto-merge when opening the PR.
5. Wait for the merge (`gh pr checks --watch`, `gh pr view --json state`), check that CI and Deploy ran on main, then update the local main (the `syncing-main` skill).

- Rebase, not squash, so each commit's header and `Fixes HAY-N` survive. When a branch falls behind, rebase onto `origin/main` and `git push --force-with-lease`.
- PRs from Cursor are not auto-merged: review them and leave the merge to the user. Don't use `/ship`.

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
- `poi-ui-conventions` — look, shared UI pieces, Japanese copy, accessibility, mobile.
- `worker-structure` — `worker/` and `shared/`, API endpoints, auth, cron, bindings.
- `d1-schema-changes` — tables and migrations.
- `writing-tests` — which test to write and how to run it.
- `e2e` — Playwright and agent-driven e2e (`npm run test:a11y`, `npm run test:e2e`).
- `verifying-in-app` — running the app and checking a change in a browser.
- `syncing-main` — updating the local main after a PR merges.
