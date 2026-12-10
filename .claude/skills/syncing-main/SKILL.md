---
name: syncing-main
description: Brings the main checkout of poi (/home/dev-container/poi, the one the :5173 dev server serves) up to date with origin/main after a pull request merges — switches back to main, fast-forwards it, deletes the merged local branch, and applies what the dev server does not pick up by itself (npm install, local D1 migrations). Use right after a PR merges (yours or someone else's), at the end of the PR flow in AGENTS.md, when the user says "main を更新して" / "pull して" / "最新にして", or when a merged change does not show up on the dev server ("dev server に反映されない", "変わってない") — even if "main" or "pull" is not mentioned.
---

# Syncing the local main after a merge

The dev server on :5173 serves the files in the main checkout. A PR merging on GitHub changes only `origin/main`, so the change does not appear on the dev server until the local `main` catches up.
Pulling while the PR is still open is a common miss: check that it has merged first.

## 1. Check the PR has merged

```sh
gh pr view <number> --json state,mergeCommit --jq '{state, sha: .mergeCommit.oid}'
```

Only continue when `state` is `MERGED`. If it is still `OPEN`, wait for it (`gh pr checks <number> --watch`) instead of pulling now.

## 2. Look before switching

```sh
cd /home/dev-container/poi
git status --short
git branch --show-current
```

- Uncommitted changes: they belong to someone (another session or the user). Don't discard or stash them away silently. If they are yours and finished, commit them on their branch first; otherwise ask.
- Worktrees under `.claude/worktrees/` are separate checkouts and are not affected; leave them alone.

## 3. Fast-forward main

```sh
git switch main
git pull --ff-only origin main
git log --oneline -1   # should be the merge commit (or later) from step 1
```

`--ff-only` refuses instead of creating a merge commit. If it refuses, local `main` has commits that are not on `origin/main`; since nobody can push to main directly, they were never shipped. Stop and report them (`git log --oneline origin/main..main`) rather than resetting.

## 4. Delete the merged branch

```sh
git branch -D <branch>   # the PR's head branch; -D because a rebase merge gives new SHAs, so -d thinks it is unmerged
```

Only delete a branch whose PR is `MERGED` (check with `gh pr list --state merged --head <branch>`). The remote branch is deleted by GitHub (`delete_branch_on_merge`); `git fetch --prune` drops the stale remote ref.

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
