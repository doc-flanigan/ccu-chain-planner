# ccugame.app notes

## Reading data (IndexedDB)

Open a Chrome tab on `https://ccugame.app/manifest.webmanifest`: a light page on ccugame's origin,
so `indexedDB.open('ccugame')` works without the app's UI running. Run JS with javascript_tool, write
the output into `document.body` as a `<pre>`, then read it with get_page_text.
- javascript_tool return values are cut off around 1,000 characters, and output containing a URL with
  a query string gets blocked, so always go through the `<pre>`.
- Only ever read. Never `put`/`delete` in IndexedDB.

Stores (each holds one record with an `entities` map unless noted):

| Store | What's in it |
|---|---|
| `rsiStoreUpgrades` | ships with `name`, `msrp` (cents), `skus[{price, title "Standard Edition"/"Warbond Edition", available, items}]`; also `blacklistedCcuSourceShipIds` (ships RSI won't sell a CCU *from*) |
| `rsiStoreAllShips` | every ship: `name`, `msrp` (cents) |
| `userCcu` | owned CCUs: `shipFromName`, `shipToName`, `account`, `place` (hangar/buyback), `isGiftable`, `isGifted`, `pledgeIds[]`, `pledgeValue{amount,…}` |
| `hangarByAccounts` | pledges: `pledgeId`, `title`, `insurance`, `isGiftable`, `items[{name, kind}]`, `upgradePath[]` |
| `createCcuChain` | builder settings: `forceExcludedCcus[]` (origin "upgrades" = hangar, "buyback"), `disableCredits`, `excludeSavedChains`, `optimizationTarget` |
| `savedCcuChains` | saved chains: `name`, `ts`, `options`, `chain[]` (step 0 = base: `name`, `pledgeId`; later steps: `shipFrom`, `shipTo`, `origin` store/hangar, `isWarbondFromStore`, `requiredCredits`, `pledgeValue`, `msrpFrom`, `msrpTo`, `pledgeId`) |
| `storeCredits` | `entities[account].credits` |
| `lastUpdatesByAccounts` | refresh timestamps (`hangar[account].seconds`, store, …) |
| `the-impound` | Impound market prices (ships and CCUs), keyed by shipFromId/shipToId |

`scripts/export_snapshot.browser.js` turns these into the solver's `snapshot.json`.

A store upgrade X > Y costs (Y's edition price − X's msrp). RSI only sells it if that's above zero
and X isn't blacklisted. ccugame's store prices can lag RSI by a day; the RSI verify step decides.

## Refreshing

Path: avatar (top right) > **Refresh Store** / **Refresh Hangar**. Store refresh can run 5+
minutes. Check `lastUpdatesByAccounts` to see whether it finished.

## Building and saving a chain (Phase 2)

The chain builder: pick the base pledge from the hangar picker and the target ship, then calculate.
- **"Lowest amount of new money" assumes unlimited store credit**, so it skips $10 warbonds and
  costs more. Tick **"Don't use Store Credits"** while building; that reproduces the solver's
  chains. Untick it when finished (restore whatever it was before).
- **"Exclude Saved Chains"** makes saved chains reserve their CCUs, so later chains don't reuse
  them. Delete a superseded saved chain before rebuilding it.
- The **hangar picker groups identical pledges** into one row and picks the pledge itself (it picked
  the highest IDs). After saving, read `savedCcuChains` → `chain[0].pledgeId` and rename the chain
  (pencil icon) so the name carries the real base pledge ID.
- Name chains like `1/3 Perseus SELL - UTV 12345678 - $155` (build, purpose, base pledge ID, cost).
- The builder panel shifts after calculating. Click options and buttons through their DOM elements
  (javascript_tool `.click()` on the element found by its exact text), not screen coordinates. A
  coordinate misclick once toggled "Exclude gifted CCUs".
- Save Chain opens a dialog with a name input; set it, check the value, then click "Save CCU chain".
- Compare each saved chain to the plan step by step (from, to, origin, warbond flag, cost). If the user
  changed one, check the rules on their version (negative-value CCUs: pledgeValue > msrpTo − msrpFrom).
- **Never** click "Add 'Store' Items to Cart" (right next to Save Chain), "Ignore", or edit the
  Force Exclude list.
