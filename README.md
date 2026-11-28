# CCU Chain Planner: a Claude Code skill for Star Citizen

Tell Claude which ships you want to build from your hangar. It works out the cheapest set of CCU
(Cross-Chassis Upgrade) chains for all of them at once, checks every price live on the RSI store,
can fill your RSI cart for you to check out, and then walks you through applying each upgrade in your
hangar, one step at a time.

It never types your password, never checks out, and never melts or gifts anything. You make every
final click.

Made by Doc_Flanigan. Fan-made, not affiliated with Cloud Imperium Games, Roberts Space Industries
or ccugame.app.

## Why use it instead of planning by hand

- **It plans all your ships together.** If you plan one ship at a time, two chains can easily
  count on the same CCU. The planner solves every build at once, so each owned CCU is used only
  once, where it saves the most.
- **It finds the cheapest answer, not just a good one.** It weighs every CCU you own, every store
  upgrade and every warbond on sale today. It knows the difference between credit and cash, and
  between giftable and non-giftable.
- **It checks today's prices.** Warbonds come and go daily, and tools can show SKUs you can't
  actually buy. Every price in your plan is checked against the live store before you spend
  anything.
- **It follows your rules.** It never uses CCUs on your ccugame Force Exclude list or pledges on
  your keep list. It skips any CCU you paid more for than the value it adds. Giftable CCUs are
  kept for resale, and non-giftable ones are used first.
- **It keeps the apply phase straight.** This is the part people get wrong. A long run can be
  dozens of applies across 10-per-page hangar lists, and one wrong click is permanent. The planner
  tracks every step, finds the right item and checks each result before you move on. It was built
  on, and tested against, a real run of 6 chains and 36 apply steps.

## Safe by design

**Planning is read-only.** Reading ccugame, solving the chains and checking RSI prices only look at
your data. Nothing is bought, carted, applied or changed, so you can run plans as often as you like
just to see the numbers.

After that, every step needs your go-ahead:

| Step | What Claude does | What you do |
|---|---|---|
| Plan | Reads data, solves, checks prices | Review the plan |
| Cart | Adds items, **only when you say go** | Check out yourself |
| Apply | Finds the CCU, opens the dialog, checks the numbers | Pick the pledge, type your password, click Apply |

**It never:**
- types or stores your password
- checks out or spends money
- melts (Exchange) or gifts anything
- changes your ccugame Force Exclude list

## What you need

| Requirement | Why | Get it |
|---|---|---|
| **A paid Claude plan** (Pro, Max, Team or Enterprise) | Claude Code and Claude in Chrome need one. Browser work uses your plan's limits faster than chat. | [claude.com/pricing](https://claude.com/pricing) |
| **Claude Code** | Runs the skill. | [code.claude.com/docs](https://code.claude.com/docs/en/overview) |
| **Google Chrome** (or Edge) | Claude works in your own signed-in browser. | [google.com/chrome](https://www.google.com/chrome/) |
| **Claude in Chrome** extension | Lets Claude Code read pages and click in Chrome. Start Claude Code with `claude --chrome`. | [claude.com/chrome](https://claude.com/chrome) · [setup guide](https://code.claude.com/docs/en/chrome) |
| **Node.js** 18 or newer | Runs the chain solver on your computer. | [nodejs.org](https://nodejs.org/) |
| **An RSI account**, signed in in Chrome | Your hangar, store credit and the upgrade store. | [robertsspaceindustries.com](https://robertsspaceindustries.com/) |
| **ccugame.app** | Holds your hangar, CCUs and store prices, which the planner reads. | [ccugame.app](https://ccugame.app/) |
| **Star Citizen CCU Game** extension | ccugame's companion extension that reads your RSI hangar into ccugame. Run a hangar sync before planning. | [Chrome Web Store](https://chromewebstore.google.com/detail/star-citizen-ccu-game/efkaeodcipbmkhbbfmiagjcnnlhdkdlf) |
| *Recommended:* **Star Citizen Hangar XPLORer** extension | Makes the RSI hangar page much easier to read, which helps when you check each applied upgrade. The planner works without it. | [Chrome Web Store](https://chromewebstore.google.com/detail/star-citizen-hangar-xplor/bhkgemjdepodofcnmekdobmmbifemhkc) |

## Install

1. Install everything in the table and sign in to RSI and ccugame in Chrome.
2. In ccugame, sync your hangar with the CCU Game extension, then use avatar > **Refresh Store**.
3. Put this repo in your Claude skills folder as `ccu-chain-planner`. Either:
   - **With git** (easy to update later with `git pull`):
     ```bash
     git clone https://github.com/doc-flanigan/ccu-chain-planner.git ~/.claude/skills/ccu-chain-planner
     ```
     On Windows PowerShell, end it with `$HOME\.claude\skills\ccu-chain-planner` instead.
   - **Without git:** on GitHub click **Code > Download ZIP**, unzip it, rename the folder from
     `ccu-chain-planner-main` to `ccu-chain-planner`, and move it into
     `C:\Users\<you>\.claude\skills\` (Windows) or `~/.claude/skills/` (macOS / Linux).

   `SKILL.md` must sit directly inside `ccu-chain-planner`, not in a folder inside it.
4. Start Claude Code with Chrome connected: `claude --chrome`.
5. Optional: copy `config.example.json` to `~/.claude/ccu-chain-planner/config.json` and fill in
   your RSI handle and the pledges you never want touched. Otherwise Claude asks on the first run.

## Use

Say what you want, for example:

> Plan CCU chains to build a Perseus from one of my UTV tokens and a Liberator from any giftable
> token. Keep my Aurora.

Claude will:
1. **Plan:** read your ccugame data, solve all chains together (so two builds never count on the
   same CCU), and check every purchase against the live RSI store, including today's warbonds. You
   get each chain step by step, the total new money, and how much store credit covers.
2. **Cart (only when you say go):** add the upgrades to your RSI cart (warbonds are one per order
   and cash only, so they get their own orders) and stop. **You** review and check out.
3. **Apply:** for each step it finds the right CCU in your hangar, opens "Apply upgrade", checks the
   numbers and tells you which pledge to pick. **You** pick it, type your password and click Apply.
   Then it confirms the step landed and sets up the next.

Your hangar data and plans stay on your computer in `~/.claude/ccu-chain-planner/`.

## Rules it follows by default

- Doesn't use CCUs on your ccugame **Force Exclude** list.
- Doesn't use an owned CCU that cost more than the value it adds.
- Uses non-giftable CCUs (applying them doesn't stop a giftable token being giftable) before
  giftable copies, which keep resale value.
- Never uses pledges on your keep list.

You can change these in `config.json`.

## Good to know

- **Applying an upgrade is permanent.** Read each step before you click Apply.
- Store prices and warbonds change daily. Plan, verify and buy on the same day.
- Since 30 Oct 2026, RSI only lets new purchases be gifted if "Buying as a gift?" is ticked at
  checkout, and anything bought with store credit can't be gifted. Check RSI's Gifting FAQ.
- This automates your own browser session on RSI and ccugame. Check their terms of service, and
  use it at your own risk.
- Claude can make mistakes. The plan shows every step and price; check them.

## Files

| File | What it is |
|---|---|
| `SKILL.md` | Instructions Claude follows |
| `reference/ccugame.md`, `reference/rsi.md` | How ccugame and the RSI pages work, and their quirks |
| `scripts/export_snapshot.browser.js` | Reads your ccugame data (read-only) into `snapshot.json` |
| `scripts/solve.js` | Finds the cheapest set of chains (exact; runs locally with Node.js) |
| `scripts/rsi_verify.browser.js` | Checks each planned purchase against the live RSI store (read-only) |
| `config.example.json`, `builds.example.json` | Templates |

License: MIT.
