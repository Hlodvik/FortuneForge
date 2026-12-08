# Worktree preservation audit — 2026-12-07

The owner requested consolidation on main, removal of redundant worktrees after deployment, and preservation of every worktree with unique work. No unrelated branches are merged as part of this release. Existing ignored review evidence and local state are also preserved conservatively.

| Worktree | Commits absent from main | Tracked/untracked changes | Other preserved files | Action |
|---|---:|---:|---|---|
| C:/Users/Lctiv/Documents/Codex/2026-10-31/task/FortuneForge-midnight-vault | 0 | 19 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/Documents/Codex/2026-11-09/yo-2/work/FortuneForge-jungle | 0 | 98 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-amazing-catch-rea | 0 | 0 | 1 ignored state/evidence/source files | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-pirates-controls-release-20261101 | 0 | 0 | None outside ordinary dependency/build outputs | Eligible for removal after successful deployment |
| C:/Users/Lctiv/source/repos/FortuneForge-pirates-release-review | 0 | 26 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-rainbow-realm | 4 | 0 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-rainbow-release-20261102 | 0 | 0 | None outside ordinary dependency/build outputs | Eligible for removal after successful deployment |
| C:/Users/Lctiv/source/repos/FortuneForge-reel-riches-release-20261031 | 0 | 0 | None outside ordinary dependency/build outputs | Eligible for removal after successful deployment |
| C:/Users/Lctiv/source/repos/FortuneForge-release-gates-review | 1 | 0 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-server-test-gates | 0 | 0 | None outside ordinary dependency/build outputs | Eligible for removal after successful deployment |
| C:/Users/Lctiv/source/repos/FortuneForge-sicbo-release-gate | 1 | 2 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-solitaire-managed-queue | 0 | 0 | 16 ignored state/evidence/source files | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-three-card-poker | 0 | 0 | 13 ignored state/evidence/source files | Preserve untouched |
| C:/Users/Lctiv/source/repos/FortuneForge-ux-cycle | 46 | 0 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/main/.tmp/disco-main-integration | 0 | 0 | None outside ordinary dependency/build outputs | Eligible for removal after successful deployment |
| C:/Users/Lctiv/source/repos/main/.tmp/gold-foundry-commit | 0 | 0 | 251 ignored state/evidence/source files | Preserve untouched |
| C:/Users/Lctiv/source/repos/main/.tmp/gold-foundry-main-integration | 0 | 2 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/main/.tmp/jade-dragon | 0 | 0 | 588 ignored state/evidence/source files | Preserve untouched |
| C:/Users/Lctiv/source/repos/main/.tmp/olympus-main-export | 1 | 2 | None outside ordinary dependency/build outputs | Preserve untouched |
| C:/Users/Lctiv/source/repos/main/.tmp/olympus-main-verify | 0 | 0 | None outside ordinary dependency/build outputs | Eligible for removal after successful deployment |

The Jade Dragon checkout initially rejected Git reads because of its previous Windows owner. A command-scoped safe.directory exception was used for the read-only audit; no global trust setting was changed. It has no unique commits or tracked/untracked changes, but ignored imported source and review evidence remain, so it is preserved.

Detailed commit and changed-file samples remain locally in artifacts/release-consolidation-20261207/worktree-audit.json and worktree-ignored-audit.json.
