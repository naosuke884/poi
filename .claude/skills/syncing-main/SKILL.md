---
name: syncing-main
description: Brings the main checkout of poi (the one the :5173 dev server serves, not a worktree) up to date with origin/main after a change lands there (a push to main from a branch, a worktree or another session, or a Dependabot PR merging) — switches back to main, fast-forwards it, deletes the shipped local branch, and applies what the dev server does not pick up by itself (npm install, local D1 migrations). Use right after pushing to main from a branch or worktree, when someone else's push or a Dependabot PR lands, at the end of the push flow in AGENTS.md, when the user says "main を更新して" / "pull して" / "最新にして", or when a pushed change does not show up on the dev server ("dev server に反映されない", "変わってない") — even if "main" or "pull" is not mentioned.
---

# Syncing the local main after a change lands

The dev server on :5173 serves the files in the main checkout. A push to main from a branch, a worktree or another session, or a Dependabot PR merging, changes only `origin/main`, so the change does not appear on the dev server until the local `main` catches up.

## 1. Check the change is on origin/main

```sh
git fetch --prune
git log --oneline -5 origin/main   # the commit you expect should be here
```

For a Dependabot PR, check that it has merged (`gh pr view <number> --json state`); if it is still `OPEN`, wait for it instead of pulling now.

## 2. Look before switching

```sh
cd "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"   # the main checkout, also from a worktree
git status --short
git branch --show-current
```

- Uncommitted changes: they belong to someone (another session or the user). Don't discard or stash them away silently. If they are yours and finished, commit them on their branch first; otherwise ask.
- Worktrees under `.claude/worktrees/` are separate checkouts and are not affected; leave them alone.

## 3. Fast-forward main

```sh
git switch main
git pull --ff-only origin main
git log --oneline -1   # should be the commit from step 1 (or later)
```

`--ff-only` refuses instead of creating a merge commit. If it refuses, local `main` has commits that are not on `origin/main` yet (someone's unpushed work). Don't reset them away: report them (`git log --oneline origin/main..main`), or, if they are yours and ready, ship them through the flow in AGENTS.md (`git rebase origin/main`, checks, push).

## 4. Delete the shipped branch

```sh
git branch -D <branch>   # -D because a rebase gives new SHAs, so -d thinks it is unmerged
```

Only delete a branch whose work is on `origin/main`: `git cherry origin/main <branch>` lists every commit with `-` (an equivalent commit is on origin/main) and none with `+`.

## 5. Apply what the dev server does not pick up

Look at what the pull changed (`git diff --stat ORIG_HEAD HEAD`):

| Changed | Do |
|---|---|
| `src/**`, `worker/**`, `shared/**` | nothing; HMR / worker reload |
| `package-lock.json` | `npm install`, then `scripts/dev-server.sh restart` |
| new file under `drizzle/` | `npm run db:migrate:local` (never `--remote`) |
| `cloudflare.config.ts`, `.dev.vars`, `vite.config.ts` | nothing; the server restarts itself |
| `.wrangler/state` exists and `.cloudflare/state` does not (local D1 from before the switch to cf) | `scripts/dev-server.sh stop`, `mkdir -p .cloudflare && mv .wrangler/state .cloudflare/state`, then start it again (the layout is the same, so the user's local accounts and notes carry over) |

Then confirm the change is served, e.g. `curl -s "http://localhost:5173/<path of a changed src file>" | grep <new text>`, or a screenshot with the `verifying-in-app` skill. Tell the user to reload the page.
