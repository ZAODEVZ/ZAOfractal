# ORD-873 home-page gap check

Read-only review of the current `site/src` code before implementation.

| # | Gap | Status | Evidence |
|---:|---|---|---|
| 1 | Always-visible nav: Home, Runs, Ranks, Votes, Docs, Join | NOT DONE | `src/components/Nav.astro:6-14` has only member-gated Whitepaper, Research, Reference, Lineage, People, Bibliography, and Resources links; `:21-25` gates desktop nav behind `members-only`, while mobile nav at `:32` is also member-only. |
| 2 | Home rebuild | PARTLY | `src/pages/index.astro:37-62` has an intro and how-it-works explanation and `:113-131` has public totals; `src/components/Hero.astro:25-29` already has an early Discord CTA, but the home has no ranks, votes, or countdown sections. |
| 3 | Top-10 ranks strip with short wallets linking to full board | NOT DONE | `src/pages/index.astro:113-235` contains no ranks strip; the only current home data loads are content counts and summary at `:9-35`. |
| 4 | Snapshot totals with their snapshot date | ALREADY DONE | `src/pages/index.astro` reads the committed `data/summary.json` snapshot (`pulledAt: 2026-11-29`) and labels its totals with that date. |
| 5 | Last 5 votes | NOT DONE | `src/pages/index.astro:113-235` has no vote data or vote list; the public proposal snapshot exists in `data/orec-proposals.json` but is not loaded by the home page. |
| 6 | Run-history strip linking to `/runs` | PARTLY | `src/pages/index.astro:143` links the run ledger to `/runs`, but there is no run-history strip on the home page. |
| 7 | Next-session countdown | NOT DONE | `src/components/Hero.astro:21-23` shows a static Monday 6pm schedule and meeting number, with no countdown. |
| 8 | Join call to action moved up | ALREADY DONE | `src/components/Hero.astro:25-29` places the always-visible “Join the Discord” call to action directly below the hero intro, before the home-page sections. |
| 9 | App card | NOT DONE | `src/pages/index.astro:133-224` has no companion app card; `site/src/pages/privacy.astro:4-12` confirms the app exists and describes it, but does not surface it from home. |
| 10 | Why-it-matters line | ALREADY DONE | `src/components/Hero.astro:16-19` says Respect is a permanent public record of contributions; `src/pages/index.astro:58-60` explains its governance significance. |
| 11 | Whitepaper row | PARTLY | `src/pages/index.astro:169-177` links a Whitepaper card, but it sits inside the `members-only` block opened at `:133`, so it is not a public home-page row. |
| 12 | Reference rows | PARTLY | `src/pages/index.astro:147-189` provides Reference and Resources cards, but both are in the `members-only` block opened at `:133`; there are no public reference rows. |
| 13 | Collapsed contracts block with short addresses and copy buttons | PARTLY | `src/pages/index.astro:133-145` has a contracts/tools section, but it is not collapsed and shows full contract addresses without copy buttons. |

Note: paths in this table are relative to site/ unless they start with data/ or scripts/. Line numbers refer to the baseline commit 7d67de4 (main after #72), not to this branch.
