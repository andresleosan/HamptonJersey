---
name: publish-to-production
description: Use when Hampton work is committed locally and must reach GitHub and production — "push it", "push to main", "publish it", "deploy it", "make it live", "update GitHub", or after finishing a fix in /root/HamptonJersey or /root/hampton-hermes. Fast path for pushing main, confirming the Cloudflare Pages deploy, D1 migrations and Hermes restarts, without retry loops.
---

# Publish Hampton to production (fast path)

Budget: **under 3 minutes** of your time. Pushing takes seconds; Cloudflare Pages is live 1–2 minutes later.
Never retry a failed push in a loop, never wait on it in the background, never poll more than twice.

## What reaches production, and how

| Change | Goes live by | Check |
|---|---|---|
| Anything in the repo (`site/`, `admin/`, `server/`, `functions/`) | `git push` to `main` → Cloudflare Pages builds automatically (~1–2 min) | `curl -s https://www.hamptonestatesjersey.com/<changed public file>` shows the new content |
| New file in `migrations/` | NOT automatic. Additive only, following `docs/roadmap/CONTINUIDAD-AVANZAR.md` (local rehearsal, Time Travel bookmark, then `npx wrangler d1 migrations apply hampton --remote`) | `npx wrangler d1 migrations list hampton --remote` shows nothing pending for it |
| Hermes code in `/root/hampton-hermes` (not a git repo; files are mounted read-only) | dated backup `*.AAAA-MM-DD-antes`, then `docker compose -p hampton-hermes restart <service>` (e.g. `lector`) | `docker logs --tail 5 hampton-<service>` |

Order matters when both sides change: **app first, Hermes after** (old app + new Hermes output = "isn't a field of the template").

## Steps

Work in `/root/HamptonJersey/.worktrees/avanzar` (branch `main`). `/root/HamptonJersey` itself is Luis's design branch: never push from it.

1. Commit only your own files (`git add <paths>`, never `-A`: other sessions work in this repo).
2. Sync. Automated rounds ("Registra el lote…") push to `main` many times a day, so always:
   ```
   git fetch origin && git rebase origin/main
   ```
   Re-run only the tests for the files you touched (seconds), not the full suite (it takes >8 min).
3. Push **once**, failing fast instead of hanging:
   ```
   GIT_TERMINAL_PROMPT=0 timeout 30 git push origin HEAD:main
   ```
4. If step 3 fails with `Authentication failed`, a permission denial, or a timeout: **stop at once**. The agent shell has no
   GitHub credential; Luis's terminal does (his push takes ~3 s). Give him exactly this, labelled for his terminal:
   ```
   cd /root/HamptonJersey/.worktrees/avanzar
   git push origin HEAD:main
   ```
   If he pastes `rejected (fetch first)`: you run step 2 again, then hand him the same push. Do not investigate credentials.
5. Confirm (one check each, no loops):
   ```
   git fetch -q origin && git rev-parse --short HEAD && git rev-parse --short origin/main
   ```
   Both hashes equal = GitHub has it. Then one `curl` of a changed public file after ~60 s = production has it.
6. Then migrations and Hermes restarts from the table above, if the change needs them.

## Report to Luis

One short block: commit hash on `main`, "live on the site" (checked how), migrations/restarts done or pending, and anything
still running (e.g. Hermes re-reading the queue takes minutes per property — say that this wait is Hermes, not the push).
