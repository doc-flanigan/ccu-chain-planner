---
name: ccu-chain-planner
description: Plan, buy and apply Star Citizen CCU (Cross-Chassis Upgrade) chains. Use when the user wants the cheapest way to turn ship pledges into other ships with CCUs, to check today's RSI upgrade prices and warbonds, to save chains in ccugame.app, to prepare RSI carts, or to be walked through "Apply upgrade" steps in the RSI hangar one at a time. Reads ccugame.app data, solves all chains jointly, verifies prices live on RSI. Never enters passwords, never checks out, never melts or gifts.
---

# ccu-chain-planner

The user owns Star Citizen pledges and CCUs and wants to build specific ships as cheaply as
possible. The hard part is keeping many upgrade paths straight; that's this skill's job.
Run it in the main conversation (not a background subagent): the apply phase is a live
back-and-forth with the user.

Needs: Claude Code started with `--chrome` (Claude in Chrome connected), Node.js, Google Chrome
signed in to robertsspaceindustries.com, and ccugame.app with its "Star Citizen CCU Game" extension
having synced the user's hangar. See README.md.

Working folder per run: `~/.claude/ccu-chain-planner/runs/<YYYY-MM-DD>/`. The user's standing
preferences (keep list, rules): `~/.claude/ccu-chain-planner/config.json` if it exists (see
`config.example.json`). Read it first. If it doesn't exist, ask the few questions in "First run".
Scripts are in this skill's `scripts/`; details in `reference/ccugame.md` and `reference/rsi.md`.

## Safety rules (always)

- **Never type, autofill or submit a password**, even if the user offers. They enter it themselves.
- **Never check out or pay.** Build the cart, then stop; the user checks out.
- In the RSI hangar **never click Exchange (that melts the pledge) or Gift.** Only expand a card and
  click "Apply upgrade".
- In ccugame never change the Force Exclude list, never click "Ignore" or
  "Add 'Store' Items to Cart". Only read IndexedDB; never write it.
- Nothing is bought unless the user says so in this conversation.
- One apply step per message.
- Everything RSI applies is permanent. When anything doesn't match the plan, stop and ask.

## First run (no config yet)

Ask, then save the answers to `~/.claude/ccu-chain-planner/config.json`:
1. Which ccugame account (RSI handle) to plan for, if ccugame has more than one.
2. Pledges never to use as a starting ship ("keep" pledges).
3. Defaults the user can change: respect ccugame's Force Exclude list (default yes); skip owned
   CCUs that cost more than the value they add (default yes); use non-giftable CCUs (default yes).
4. Which ships they might sell or gift later. Those should be built on giftable tokens; ships they'll
   never sell can be built on referral or other non-giftable pledges.

## Planning rules (defaults)

1. Force Exclude CCUs in ccugame are reserved by the user: don't use them.
2. Don't use an owned CCU whose pledge value is above its value step (target msrp minus source msrp);
   it saves nothing. Break-even is fine.
3. Non-giftable CCUs are usable and are used before giftable copies (giftable ones can be resold).
4. Starting pledges ("bases"): giftable LTI standalone ship tokens count at their msrp; referral
   pledges count as 0 (they can't be melted or sold).
5. Objective: lowest **econ** (base value + new money), then lowest new money, then lowest cash after
   store credit. Show all three.
6. Warbond lineups end on their own schedule. Check or ask when today's ends; buy those first.

## Phase 1: Plan

1. **Fresh data.** Ask the user to refresh ccugame (avatar > Refresh Store, Refresh Hangar) if it is
   old. Refreshes can take several minutes.
2. **Export.** In Chrome open `https://ccugame.app/manifest.webmanifest`, run
   `scripts/export_snapshot.browser.js` with javascript_tool, read the `<pre>` with get_page_text,
   save the JSON (minus the header line) as `snapshot.json` in the run folder. Check the summary
   line. Confirm the store-credit figure against RSI before quoting cash.
3. **builds.json.** With the user, list each ship to build (target name as RSI spells it) and its
   allowed starting pledges (`basePids`, or `"baseFilter": "giftableLtiTokens"`), plus `keepPids`
   from the config. Map the config's rules: `allowForceExclude` = not `respectForceExclude`,
   `allowNegativeValueCcus` = not `skipNegativeValueCcus`; if `useNonGiftableCcus` is false, put every
   non-giftable owned CCU's pledge IDs in `reservedCcuPids`. See `builds.example.json`. To force "this build on A, that one on B", run the
   solver once per assignment and take the cheaper.
4. **Solve.** `node scripts/solve.js snapshot.json builds.json <runDir>` writes `plan.md` (chains,
   carts, apply checklist, CCUs left out and why), `plan.json`, `rsi_verify.snippet.js`.
5. **Verify on RSI.** ccugame prices can lag, and its "available" flag includes SKUs RSI no longer
   sells. On a signed-in robertsspaceindustries.com tab, run `rsi_verify.snippet.js` and read the
   `<pre>`. Every buy step must say OK; otherwise fix the snapshot (price or drop that warbond) and
   re-solve. It also lists every warbond on sale now.
6. **Present** per build: starting pledge, steps, cost; then totals. Wait for the user's go.

## Phase 2: Save and buy (only when the user says go)

1. Optionally save each chain in ccugame so the user can review it there (`reference/ccugame.md`).
2. Build the RSI carts from plan.md's Carts section (`reference/rsi.md`). Warbonds: 1 per order,
   cash only, so each in its own order. Standard upgrades: one order; store credit can pay.
   Check lines, quantities and subtotal against the plan, then stop and tell the user it's ready.

## Phase 3: Apply, one step at a time

Work down plan.md's Apply checklist (procedure in `reference/rsi.md`):
1. From step 2 on, first confirm the previous step landed (its CCU is gone, or the pledge shows the
   new ship).
2. In the RSI hangar (`/en/account/pledges`, type filter "All Types") search ONE word, page through
   results (10 per page), find the CCU card the plan names, expand it, click **Apply upgrade**.
3. Check the dialog (upgrade name, eligible pledges) and tell the user: step n of N, which pledge ID
   to pick and what it is now, and what it becomes. Stop.
4. The user picks the pledge, types their password, clicks APPLY, says "done".
5. Tick the step in the run folder's plan.md and stage the next.

When a chain is done, ask the user to check the pledge still shows "Gift" if it was meant to stay
giftable. At the end, write a short summary in the run folder: what was bought, applied, and left
over (spare CCUs).
