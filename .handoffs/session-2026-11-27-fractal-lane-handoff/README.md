# Session handoff - 2026-11-27 19:15 EST
> from Mac, fractal lane pane (worktree ~/orca/workspaces/ZAOfractal/fractal, branch fractal/member-attendance) -> to a fresh fractal lane pane on this Mac
> doc: /Users/zaalpanthaki/orca/workspaces/ZAOfractal/fractal/.handoffs/session-2026-11-27-fractal-lane-handoff/README.md
> chain: none (the hook-written map of this session is .handoffs/session-2026-11-27-e20bb94d-end/README.md)

## Receiver instructions (read me FIRST, then do exactly this)

You just received a handoff bundle. Do NOT start work yet. Do this:

1. Read ALL sections below (A through E) before responding to anything.
2. Section C has no diff: every branch is committed and pushed.
3. Create TaskList entries from section A.
4. Use section B as your "why". Do not re-litigate those decisions unless new info surfaces.
5. Section D: nothing is running.
6. Use section E as your cold-start map.
7. Report to orchestrator5 with `orca orchestration send --to term_13fe91ae-7812-4eb4-a25b-536c7f4c01a8` (counts only, no names), and tell Zaal in one line: "Ingested handoff fractal-lane-handoff. 5 tasks queued. Ready."
8. If you /handoff later, set `chain:` to this bundle's path.

## A. Tasks to absorb (paste these into your TODO list)
- [ ] ORD-918, other Supabase projects: when Zaal connects ZID and ZUKE (he sends the project Reference IDs later; he runs the connect step himself, never an agent) and ZAOcowork (command already on the backup page), classify every table and copy class (a) into private Notion databases under the backup page. Same rules: money tables held, secret tables never copied, count-verify each copy, record "Copied rows" on the class database. Do not unpause the paused project.
- [ ] ORD-902 profile PRs: ZAODEVZ/ZAOfractal #71 is OPEN and HELD (home plan undecided). When it merges, open `fractal/member-respect` then `fractal/member-attendance` against main with `zao-pr-open` (it refuses stacked bases). Both branches are pushed and verified.
- [ ] ORD-908 home plan: the 4 defaults are ON HOLD while Zaal decides them with Max chat. Do not act on them. Fixed by Zaal: the profile path is thezao.com/profile (not /m). bettercallzaal/zao-website #87 (thezao.com/fractal, no member data) is OPEN, checks pass at 19:06 EST, waits on Zaal's merge.
- [ ] ORD-904 call list: 176 people, 129 drafts on private pages. One partner was removed on Zaal's word (gap left at call list row 74 and drafts row 32). Nothing is sent; Zaal texts people himself. Next only if Zaal asks: a private row-by-row check of notes and role for the 295 CRM people with empty Notes, against ZAO OS crm_contacts and contacts.
- [ ] Close-out you still owe: flip the vault brief handoffs/fractal.md status to consumed (needs a vault push) and update the fractal row in BLACKBOARD WORK PACKETS via `zao-inflight-row --lane fractal --row-file -`.

## B. Why - decisions + pivots + ruled-out paths
- Everything with names, handles or wallets went to private Notion pages (The ZAO teamspace or private workspace pages). The public ZAOfractal repo holds no names. Rule from the lane brief and Zaal.
- Supabase backup (ORD-918), Zaal's rulings 27 Nov about 17:38 EST: hold the 11 money tables; never copy the 12 secret tables; transcripts and moderation_log stay in Supabase; contact lists (contacts, crm_contacts) not copied; users, artists and team_members copied without secret columns (artists also without fee). 26 databases, 832 rows copied, 0 mismatches. A Notion copy is not a restore; the real restore paths are on the backup page.
- "Eden Creators" in ORD-918 was read as the workspace. Writes stay out of the shared "The ZAO + Eden Creators" teamspace (ORD-865 rule).
- ZAO OS contacts and crm_contacts are two copies of the CRM's own Airtable import (842 of 844 and 857 of 858 exact name matches, no emails or phones). They were counted, not merged. There is no shared ID.
- ZAOstock data: the live database is Supabase yjrlaxpjusmrfylumban (owner bettercallzaal); its Vercel project za-ostock is on the ZAO team. The 22 stock_* tables in the ZAO OS database are a stale copy, and 7 of their rows exist only there, so archive before any drop. An earlier ORD-910 line put yjrlax in the ZAO team; that was wrong and is corrected in the row.
- A plain-text ZAOstock team login code was redacted in the Notion copy. It is still live in Supabase. Zaal's to-do #449 (CLICKS) says to reissue it.
- Friction to not rediscover:
  - The auto-mode classifier blocked reading ZAO OS .env files ("Unauthorized Access") and a sed edit of the root package.json test list ("Undermining Oversight"). Do not reshape around either. Supabase access now goes through the MCP servers `supabase` (efsx, ZAO OS) and `supabase-zaostock` (yjrlax); both are connected, read only by rule.
  - `zao-pr-open` refuses stacked PRs and needs `ZAO_LANE=fractal` outside an Orca workspace. `zao-review-dispatch` found no live review pane, so #71 and #87 have no reviewer.
  - Notion reserves the column name `content` (renamed `content_` or `content_text`). It saves JSON-array-looking text as an empty list unless the text starts with a backslash.
  - Clock: earlier in this session I wrote stamps without running date, up to 30 minutes ahead (logged with zao-mistake, shape stamp-ahead-of-clock). Run `date` in the same step as any stamp.

## C. Git state
- Repo: ZAODEVZ/ZAOfractal, worktree ~/orca/workspaces/ZAOfractal/fractal. Branch `fractal/member-attendance` (ahead 0, behind 0, dirty 0, untracked 0). Last commit `46fde11 - site: ZOR-era attendance on member profiles (ORD-902 PR 3 of 3)`. Measured with handoff-build.sh git at 19:06 EST.
- Pushed branches (local = origin): `fractal/member-profile-route` 25a7a56 (PR #71), `fractal/member-respect` b1a40ec, `fractal/member-attendance` 46fde11.
- zao-website: branch `ws/thezao-fractal-page` 6d00a03 pushed, PR #87. Its worktree is in this session's scratchpad (temporary); work from a fresh worktree if you need it.
- Uncommitted diff: none.

## D. In-flight
- Background jobs: none. Subagents: none (both copy agents finished and were verified). Scheduled wakeups: none.
- Open question to Zaal: none pending in this pane. He has the ZID and ZUKE IDs to send, and the home-plan defaults to decide.

## E. Cold-start map (read if you are confused)
- Notion (all private):
  - Lane linking page (Waiting on Zaal): https://app.notion.com/p/425074f5adac810f86f8ddccb03a097c
  - Call list v2: https://app.notion.com/p/425074f5adac81adba0fda4ce4a54555 ; drafts v1: https://app.notion.com/p/425074f5adac81878904e5f2c2795208
  - Sunday texts (ORD-865): https://app.notion.com/p/425074f5adac81998715f5a35c96ceaf
  - Home plan (ORD-908): https://app.notion.com/p/425074f5adac811aa2c5eaed6597e4c8
  - ZAOstock data plan (ORD-913): https://app.notion.com/p/425074f5adac817ab17dd5d34e30f489
  - Supabase backup (ORD-918), with the class database and 26 copies: https://app.notion.com/p/425074f5adac8116bbc3e49d08353695
- Agent orders rows this lane works: ORD-865, 872, 873, 902, 904, 908, 910, 913, 918 (Agent = Orca orchestrator; post Results with "[fractal lane, Mac]" on line 1).
- Files written in the repo: site/src/lib/members.ts, site/src/pages/member/*, scripts/pull-public-names.mjs (+ test), data/public-names.json. In zao-website: app/fractal/page.tsx, lib/constants.ts, app/sitemap.ts.
- Skills invoked: /handoff once (this bundle).
- Memory writes: none.
- Mental model: the fractal lane is mostly waiting on Zaal. The PRs are open and held, the home-plan defaults are on hold, and the call drafts are ready for him to send himself. The live open thread is the Supabase backup: two of six projects are done, and the others wait on his connect steps.

## Inline copy-paste block (for fast receiver paste)

```
Ingest the bundle at /Users/zaalpanthaki/orca/workspaces/ZAOfractal/fractal/.handoffs/session-2026-11-27-fractal-lane-handoff/README.md and follow receiver instructions at the top. 5 tasks to absorb.
```
