# ZAO Fractal Governance Fork - Design Spec

Date: 2026-07-21
Status: Draft for Zaal review
Goal: Bring the fractal governance stack in-house (own token + forked OREC + frontend), enfranchise every active member so more people can vote, fix wrong balances, and prove it for 4 weeks before cutover. Nothing ships to governance until it is audited and the community votes to move over.

Everything marked "verified on-chain" was read directly from Optimism mainnet this session. Everything marked "per research" is from the adversarially-verified deep-research report (13 confirmed / 12 refuted claims). Gaps are called out as NOTE.

---

## 1. Current state - step by step, how it got here

### OG Respect - the vote-weight token
- Address `0x34cE89baA7E4a4B00E17F7E4C0cb97105C216957`. Verified on-chain: thirdweb `TokenERC20` v1, ERC-20, 18 decimals, name "ZAO RESPECT TOKEN", symbol "ZAO", total supply 38,484.
- How it got here: deployed via thirdweb by Zaal. Respect was minted to members over the early fractal era (roughly fractals 1-73, through 2025). Minting was stopped ("frozen") in late 2025 - the ORDAO code-walk dates the last mint to 18 Dec 2025.
- NOTE: "frozen" is by choice, not cryptographic. Verified on-chain: `DEFAULT_ADMIN_ROLE`, `MINTER_ROLE`, and `TRANSFER_ROLE` are ALL held by one address - `0x7234...E9Af` (Zaal), and nobody else. So Zaal alone can mint, move, or re-assign roles. Transfers are restricted (thirdweb TRANSFER_ROLE): members get "transfers restricted." on transfer; the admin can move it. This is total single-key control of the governance token - the #1 thing the fork fixes.
- This is the token OREC currently reads for vote weight (`respectContract` = this address, verified on-chain). Verified: OG does NOT implement `IRespect` (`supportsInterface` false), so OREC reads it via the `IERC20.balanceOf` fallback.

### ZOR Respect - the active reward ledger
- Address `0x9885CCeEf7E8371Bf8d6f2413723D25917E7445c`. Optimystics `Respect1155` (ERC-1155), token id 0 for fungible balance.
- How it got here: adopted when ZAO moved to ORDAO/OREC (~Sep 2025). Every weekly Respect Game result since is minted here by OREC.
- Verified on-chain: hard soulbound - `safeTransferFrom` reverts for EVERYONE including the admin (no `TRANSFER_ROLE`, no `hasRole`; it is not a thirdweb contract). Owner = the OREC executor, so only OREC can mint. Does NOT confer vote weight (OREC reads OG, not ZOR).
- This is the vote-weight gap: active members earn ZOR but cannot vote.

### OREC - the governance executor
- Address `0xcB05F9254765CA521F7698e61E0A6CA6456Be532`. Optimystics OREC (Optimistic Respect-based Executive Contract), GPL-3.0.
- How it got here: deployed by Optimystics for ZAO (~Sep 2025); 242+ transactions as of May 2026 (per docs).
- Verified on-chain: non-proxy (EIP-1967 slots empty, so non-upgradeable), self-owned (`owner()` returns itself). Live params: `voteLen` 259200s (72h), `vetoLen` 259200s (72h), `minWeight` 1000, `_maxVoteWeight` = `type(uint128).max - 1` (a type bound, NOT a real cap - so no whale-flattening today).
- Passing rule (verified source + research): `noWeight*2 < yesWeight AND yesWeight >= minWeight`.
- NOTE (corrects the whitepaper): weight is captured LIVE at vote time (`_vote` calls `voteWeightOf(msg.sender)` when the voter casts), NOT snapshotted at proposal creation. There is no `getPastVotes`/checkpointing. The research refuted (0-3) the claim that OREC reads historical balances.
- Cutover mechanism: `setRespectContract(newToken)` is `onlyOwner`; owner is OREC itself, so repointing requires a passed OREC proposal. This is the safe, community-gated switch.

### On-chain provenance gaps (NOTE)
- Exact deployment blocks and the full mint history (who got what, when) need an indexer - public RPC caps `eth_getLogs` and the Dune MCP has no execution tier on this account. The corrected amounts therefore come from the fractal's own records (see section 4), not reconstructed from chain events.

---

## 2. Verified design constraints (research + on-chain)

1. **No checkpointing / no ERC20Votes.** OREC reads live `balanceOf`/`respectOf` at vote time. The new token needs only a balance - NOT ERC-5805/getPastVotes. Adopting ERC20Votes would add its self-delegation trap (undelegated holders have zero votes until they `delegate(self)`) - a footgun that would *hurt* the "more voting" goal. Decision: keep OREC's live-balance design; plain balance token.
2. **Soulbound is load-bearing for security, not just philosophy.** OREC's live-balance design is only safe because the token is non-transferable - you cannot flash-borrow a soulbound token to swing a vote. The soulbound property MUST hold with no admin bypass.
3. **Token interface:** implement `IRespect.respectOf()` + `IERC165` (OREC's explicit path), which for a fungible token just returns the balance. ERC-20 `balanceOf` also works via fallback; implement both.
4. **Soulbound mechanism (OZ v5):** override `_update` to revert unless `from == address(0)` (mint) or `to == address(0)` (burn). Do NOT use `_beforeTokenTransfer` (removed in v5) or ERC-5192 (NFT-only, does not apply to ERC-20).
5. **Mint authority = governance, never a personal EOA.** The new token's minter is the forked OREC (or a governance-controlled minter role). This fixes today's single-key OG.
6. **No upstream audit exists** (confirmed 3-0). We own the first security review; a dedicated audit is required before governance cutover.
7. **License:** OREC is GPL-3.0-or-later; the fork stays GPL-3.0.

---

## 3. Target architecture (Approach 1 - unified soulbound Respect)

One new token that is BOTH reward and vote weight. Components:

1. **`Respect` token (new).** Soulbound ERC-20 implementing `IRespect`. Non-transferable via `_update`. Mint/burn only by an authorized minter (the forked OREC + optionally a genesis minter used once then renounced). No checkpointing, no delegation. Balance = a member's current fungible Respect = their live vote weight.
2. **Existing OREC - unchanged (DECISION: no fork).** Keep the live OREC `0xcB05...` exactly as-is. The new token becomes its `respectContract` via one governance proposal (`setRespectContract`). This is the lowest-risk path: nothing about the vote/veto/execute mechanics changes, there is no OREC code to audit, and everyone still gets enfranchised because OREC now reads the new (seeded) token for weight. Tradeoff accepted: OREC keeps its current params (72h/72h, minWeight 1000, no real weight cap) - we do not gain the cap lever here. Mint authority over the new token is granted to OREC (and/or a genesis minter used once), so weekly awards still mint through governance.
3. **Frontend.** The /fractals voting + dashboard UI pointed at the new stack, cleaner presentation; shows the shadow system during the parallel run.
4. **Seed pipeline.** A deterministic, reviewable script that reads the source of truth (section 4), computes each member's corrected lifetime Respect, and produces the genesis mint list. Output is verifiable against the source before any mint.

Old OG + ZOR remain untouched as the historical record.

---

## 4. Genesis source of truth (Zaal's call: use the new fractal)

The corrected balances come from the **new fractal's own records in the ZAOOS Supabase**, not from chain-event reconstruction:
- `respect_members` (canonical member + wallet + fid + totals)
- `fractal_sessions` (each week: date, era/multiplier, participants)
- `fractal_scores` (per session: member, rank, score) - the "who got what when" ledger

Genesis allocation = for each member, the sum of their corrected historical scores (OG-era) PLUS their ZOR-era contributions, producing one lifetime balance. ZOR converts 1:1 to Respect - a ZOR award already represents one earned Respect point, so no exchange rate is applied (confirm this is the intent; a different ratio is an open decision). This is the ledger that fixes the wrong amounts and enfranchises active members.

DEPENDENCY (blocking the actual seed build): this data lives in the ZAOOS Supabase project, which is not reachable from the current terminal. To build + verify the allocation, connect that project (or export the three tables). The spec pins the shape; the numbers need the data.

Verification before mint: the seed script emits (member, wallet, amount) with a per-member trace back to the source rows; Zaal signs off on the full list; the genesis mint is then a single batch that is re-checkable against the same source. History is immutable once minted (soulbound, no further genesis mints - genesis minter renounced).

---

## 5. Migration - 4-week parallel run, then community cutover

1. Deploy the new token + forked OREC (testnet first, then Optimism mainnet in shadow).
2. Genesis-mint the corrected balances to the new token.
3. For 4 weeks, submit each weekly fractal result to BOTH the live OREC and the new one. Publish a weekly diff: same rankings -> same mints -> same vote outcomes. Any divergence is investigated before proceeding.
4. Only after 4 clean weeks: a proposal on the LIVE OREC (or the agreed process) moves governance over - either the community votes to start using the new OREC, or, if we kept the same OREC and only swapped the token, an OREC proposal calls `setRespectContract(newToken)`. Cutover is a governance act, never a unilateral flip.

NOTE: parallel-run proves determinism (same input -> same output). It does not prove social outcomes; participation changes are expected and are the point (more voters).

---

## 6. Security + audit plan

- In-house first pass: Slither (static), Foundry invariant tests (soulbound never transfers; total supply == sum of balances; only minter mints; vote weight == balance), Echidna fuzzing.
- Manual review against a checklist: soulbound bypass (any path where `_update` allows a non-mint/burn transfer), mint authorization (only governance mints), reentrancy on execute, veto-window DoS, integer bounds, the live-balance-during-active-proposal timing (minting mid-proposal changes weight - decide policy), role/ownership setup (no leftover admin EOA), upgrade surface (prefer non-upgradeable like the original).
- Paid audit before cutover: OpenZeppelin / Spearbit / Code4rena / Nethermind. Formal verification is overkill for budget; a focused manual + fuzzing audit is right-sized.

---

## 7. Open decisions

1. ~~Fork OREC vs token-swap-only~~ RESOLVED: **token-swap-only.** Keep the existing OREC; only build + swap in the new token. No weight-cap lever (OREC keeps its params), which is an accepted tradeoff.
2. Mint-mid-proposal policy: since weight is live, minting Respect during an active vote changes power mid-window. Freeze mints during active proposals, or accept it?
3. Repo + tooling location: fresh Foundry repo (recommended) - name/owner.
4. Audit firm + budget.

---

## 8. Build order (each its own plan)

1. New `Respect` token (foundation) - Foundry + OZ 5, soulbound, IRespect, tested + fuzzed. START HERE: this sub-project gets its own detailed implementation plan first; the rest follow once it is built and reviewed.
2. Seed pipeline (needs ZAOOS data) - deterministic allocation + verification.
3. Frontend cleanup.
4. Parallel-run + the single `setRespectContract` cutover proposal on the existing OREC.
(No OREC fork - decision resolved.)
