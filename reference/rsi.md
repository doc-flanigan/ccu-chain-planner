# RSI website notes (robertsspaceindustries.com)

The user is signed in to RSI in their own Chrome. Use Claude in Chrome. Never enter passwords, never check out, never
click Exchange (melt) or Gift.

## Live upgrade prices (Phase 1 verify)

- The old `/pledge/ship-upgrades` page is gone (404). The upgrade tool is now a modal:
  **Pledge Store > All Products > Upgrades**.
- Its API: `POST /pledge-store/api/upgrade/v2/graphql` (same origin, sends cookies). The site-wide
  `/graphql` answers "Internal server error" for these queries. If the endpoint moves, hook
  `window.fetch` before opening the modal to capture the page's own request.
- `initShipUpgrade` lists ships and SKUs, but its `available` flag includes old restricted SKUs
  (51 "warbonds" when 12 were on sale). Don't trust it for what's buyable.
- `filterShips(fromId)` returns what RSI actually offers *from that ship*, with `upgradePrice` (cents)
  per SKU. Query it with each buy step's own starting ship. From the cheapest ship it lists every
  warbond on sale.
- `scripts/rsi_verify.browser.js` (via the generated `rsi_verify.snippet.js`) does all of this.
- RSI names can differ from ccugame's: the store says "Vanduul Blade", the hangar says "Nova Tank" or
  "600i Touring Module". The verify script matches store names.

## Carts (Phase 2, buy day only)

- In the Upgrades modal: set the **starting ship**, then the **target**, open the target and pick the
  edition (**Standard** or **Warbond**), check the price and the "can only be applied to <ship>"
  note, then **Add to cart**. The cart toast can cover the target's clear button; close it first.
- **Warbonds: 1 per order, cash only.** A second copy of the same warbond does not stack; it needs
  its own order. Put each warbond in its own cart and ask the user to check it out before the next.
- **Standard upgrades**: add each distinct one, then set quantities in the cart with each line's
  "+" button using **real clicks** (a JS click on "+" didn't register).
- Verify the cart lines, quantities and subtotal against `plan.md`, then stop. The user checks out.
- At checkout, store credit can pay up to the item subtotal ("Add store credits" > MAX). Sales tax is
  (where it applies) is charged only on the cash part. RSI warns that items bought on an order using credit are
  non-giftable; for CCUs that's fine (applying them keeps a giftable token giftable).
- Since 2026-10-30, a pledge bought after that date can only be gifted if "Buying as a gift?" is
  ticked at checkout. Leave it unticked unless the user says otherwise. Gift cap $1,000 per 24 h.
- Warbond lineups end at their own time (once about 10:00 US Central, not the 16:00 UTC ccugame
  refresh). Ask the user, or check the store; buy time-limited items first.

## Applying an upgrade (Phase 3)

1. Go to `/en/account/pledges`. Set the type filter to **All Types** first.
2. Search **one word**: multi-word searches return nothing. Upgrade cards are titled like
   "Pitbull to Nova Tank (117127244)", so search the rarer ship name. Results are **10 per page**;
   page through, because the right copy may be on page 2-4. If a search misses, try the other ship
   in the title.
3. Expand the card with its arrow. Buttons: **Apply upgrade**, Exchange (= melt), Gift. Click only
   **Apply upgrade** (leftmost).
4. The dialog lists the eligible pledges (those currently the "from" ship). Check the upgrade name
   and number match the plan, and that the target pledge ID is in the list. Tell the user which
   #ID to pick and what it is now. When several identical pledges exist (e.g. three Pitbulls), make
   the ID explicit.
5. The user picks the pledge, NEXT, types their password ("This action is PERMANENT"), clicks APPLY.
6. Before staging the next step, confirm the last one landed: the used CCU card is gone and/or the
   target pledge now shows the new ship (e.g. "SHIP - NOVA - LTI").

Pace: exactly one step per message. When the user says "done", check, tick, stage the next.
