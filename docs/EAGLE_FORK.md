# Eagle fork

This is a fork of the MIT-licensed [Party Console by Ryan Haines and contributors](https://github.com/Ryan-Haines/adventureland-party-console). The upstream license (`LICENSE`) and third-party notices (`THIRD_PARTY_NOTICES.md`) are unchanged. Upstream code stays upstream's work; the changes listed here are additions on top of it.

## Branches

- `main` mirrors upstream (state of the fork point, 2026-10-30, release 1.5). Do not commit to it.
- `eagle` is the working branch with our changes (the only branch we run).

## Remotes

```
origin    https://github.com/Eaglescream/adventureland-party-console.git   (this fork)
upstream  https://github.com/Ryan-Haines/adventureland-party-console.git  (original)
```

## Pulling upstream updates

```
git fetch upstream
git switch eagle
git merge upstream/main        # resolve conflicts, then run the tests and the three typechecks
git push origin eagle
```

Before merging, read what changed: `git log eagle..upstream/main --oneline` and `git diff --stat eagle...upstream/main`. Run `npx tsc -p runtime/tsconfig.json --noEmit`, the same for `tools` and `dashboard`, and the gear/combat test files before deploying.

## What this fork adds

- **Gear planner and gear farm v2** (`runtime/gear-plan/*`, `tools/eagle/gear-*.ts`, dashboard gear dialog): per-class plans and presets, missing-part routes (drops, craft, exchange, market), merchant routine (upgrade, compound, stat scroll, offerings), risk classes for upgrades (safe / normal / cheap), market buy-orders with a price cap and budget, AOE-versus-single-target spot choice, settings card.
- **Cave of Many Dreams automation** (`tools/eagle/cave-auto-service.ts`, `runtime/dungeons/cave-policy.ts`).
- **Class skills and grouped combat fixes** (Fan of Knives pull safety, tank anchor, energize priority).
- **Watchdogs and tooling** (`tools/eagle/*`): stuck-group watchdog, XP/h spot regulator, kill-efficiency log.
- Local launch helpers for Windows (`Start-Console*.cmd/.vbs`, `Stop-Console.*`).

Local data (`data/`, sessions, credentials) is never committed.
