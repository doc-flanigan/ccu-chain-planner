// ccugame -> snapshot.json exporter (read-only).
// Run with Claude in Chrome javascript_tool on a tab at https://ccugame.app/manifest.webmanifest
// (a light page on ccugame's origin, so IndexedDB "ccugame" is reachable). ACCOUNT is optional:
// leave it empty to use the only account ccugame knows; with several accounts it lists them and stops.
// It writes the snapshot JSON into the page as a <pre>; read it with get_page_text, strip the
// ===CCU-SNAPSHOT=== header line, save as snapshot.json. Never writes to IndexedDB.
let ACCOUNT = ''; // the ccugame account (RSI handle) to plan for; only that one
const ALIAS = { 'Vanduul Blade': 'Blade', 'Vanduul Glaive': 'Glaive' };
const db = await new Promise((res, rej) => { const r = indexedDB.open('ccugame'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const getAll = (n) => new Promise((res) => { const tx = db.transaction(n, 'readonly'); const q = tx.objectStore(n).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); });
const upg = (await getAll('rsiStoreUpgrades'))[0];
const allShips = (await getAll('rsiStoreAllShips'))[0];
const ccuStore = (await getAll('userCcu'))[0];
const hangarVals = await getAll('hangarByAccounts');
const cc = (await getAll('createCcuChain'))[0] || {};
const credits = (await getAll('storeCredits'))[0];
const lu = (await getAll('lastUpdatesByAccounts'))[0] || {};
const saved = (await getAll('savedCcuChains'))[0];
db.close();
if (!ACCOUNT) {
  const accts = [...new Set(Object.values((ccuStore && ccuStore.entities) || {}).map((e) => e.account).filter(Boolean))];
  if (accts.length === 1) ACCOUNT = accts[0];
  else throw new Error('Set ACCOUNT to one of: ' + accts.join(', '));
}

const clean = (s) => ALIAS[(s || '').trim()] || (s || '').trim();
const ts = (x) => (x && x.seconds ? new Date(x.seconds * 1000).toISOString().slice(0, 16) + 'Z' : null);
const shipMsrp = {}, nameById = {};
for (const e of Object.values(allShips.entities)) { shipMsrp[clean(e.name)] = e.msrp / 100; nameById[e.id] = clean(e.name); }
const standardSku = {}, warbondSku = {};
for (const e of Object.values(upg.entities)) {
  const n = clean(e.name);
  if (shipMsrp[n] == null) shipMsrp[n] = e.msrp / 100;
  nameById[e.id] = nameById[e.id] || n;
  for (const s of e.skus || []) {
    if (!s.available) continue;
    const p = s.price / 100;
    if (/warbond/i.test(s.title)) warbondSku[n] = { price: p, bis: (s.items || []).some((i) => /best in show/i.test(i.title || '')) };
    else if (standardSku[n] == null || p < standardSku[n]) standardSku[n] = p;
  }
}
// NOTE: ccugame's "available" flag can include restricted SKUs (2026-11-27: 51 warbonds flagged, 12
// actually on sale). The RSI verify step is the source of truth for what is buyable today.
const blacklistedCcuSources = (upg.blacklistedCcuSourceShipIds || []).map((id) => nameById[id] || '#' + id);
const forceExclude = (cc.forceExcludedCcus || []).map((e) => ({ from: clean(e.shipFromName), to: clean(e.shipToName), origin: e.origin }));
const fx = new Set(forceExclude.filter((f) => f.origin === 'upgrades').map((f) => f.from + '|' + f.to));

// pledge values: ccugame stores money in cents elsewhere; detect units from the data
const rawVals = [];
const ownedCcus = [];
for (const e of Object.values(ccuStore.entities)) {
  if (e.account !== ACCOUNT || e.place !== 'hangar' || e.isGifted) continue;
  const from = clean(e.shipFromName), to = clean(e.shipToName);
  const amt = e.pledgeValue && typeof e.pledgeValue.amount === 'number' ? e.pledgeValue.amount : null;
  if (amt != null && shipMsrp[from] != null && shipMsrp[to] != null) rawVals.push(amt / Math.max(1, shipMsrp[to] - shipMsrp[from]));
  ownedCcus.push({ from, to, pledgeIds: (e.pledgeIds || []).slice(), giftable: !!e.isGiftable, pledgeValueRaw: amt, reserved: fx.has(from + '|' + to) });
}
rawVals.sort((a, b) => a - b);
const med = rawVals.length ? rawVals[rawVals.length >> 1] : 1;
const cents = med > 20; // a CCU's pledge value is normally about its msrp step; x100 means cents
for (const l of ownedCcus) { l.pledgeValue = l.pledgeValueRaw == null ? null : (cents ? l.pledgeValueRaw / 100 : l.pledgeValueRaw); delete l.pledgeValueRaw; }

// hangar pledges: single-ship pledges classified as token / referral
const pledgesRaw = []; const seen = new Set();
const walk = (o, d) => { if (!o || typeof o !== 'object' || d > 6) return; if (o.pledgeId && Array.isArray(o.items)) { if (!seen.has(o.pledgeId)) { seen.add(o.pledgeId); pledgesRaw.push(o); } return; } for (const k in o) walk(o[k], d + 1); };
walk(hangarVals, 0);
const pledges = [];
for (const p of pledgesRaw) {
  if (p.account !== ACCOUNT || p.place === 'buyback' || p.isGifted) continue;
  const sh = (p.items || []).filter((i) => i.kind === 'Ship');
  if (sh.length !== 1) continue;
  const txt = (p.title || '') + ' ' + (p.items || []).map((i) => i.name).join(' ');
  const lti = /lti|lifetime/i.test(p.insurance || '') || (p.items || []).some((i) => i.kind === 'Insurance' && /lifetime/i.test(i.name || ''));
  let kind = 'other';
  if (/referral|recruit/i.test(txt) && !p.isGiftable) kind = 'referral';
  else if (/standalone/i.test(p.title || '')) kind = 'token';
  pledges.push({ pid: p.pledgeId, ship: clean(sh[0].name), title: p.title, kind, giftable: !!p.isGiftable, lti, insurance: p.insurance || '', upgradesApplied: (p.upgradePath || []).length, date: p.date || null });
}
const cr = credits && credits.entities && credits.entities[ACCOUNT] ? credits.entities[ACCOUNT].credits : null;
const savedChains = saved ? Object.values(saved.entities).map((e) => ({ name: e.name, basePid: e.chain[0] && e.chain[0].pledgeId, ccuPids: e.chain.slice(1).map((s) => s.pledgeId).filter(Boolean) })) : [];
const snap = {
  schema: 'ccu-snapshot/1', account: ACCOUNT, exportedUtc: new Date().toISOString(),
  storePricesUtc: 'unknown (ccugame keeps no store timestamp in IndexedDB; the RSI verify step is authoritative)',
  hangarUtc: lu.hangar && lu.hangar[ACCOUNT] ? ts(lu.hangar[ACCOUNT]) : null,
  storeCreditRaw: cr, storeCredit: cr == null ? null : (cr > 5000 ? cr / 100 : cr), // CONFIRM on RSI before relying on it
  pledgeValueUnits: cents ? 'cents (converted)' : 'dollars',
  builderOptions: { disableCredits: cc.disableCredits, excludeSavedChains: cc.excludeSavedChains, optimizationTarget: cc.optimizationTarget },
  shipMsrp, standardSku, warbondSku, blacklistedCcuSources, forceExclude, ownedCcus, pledges, savedChains,
};
document.body.innerHTML = '';
const pre = document.createElement('pre');
pre.textContent = '===CCU-SNAPSHOT===\n' + JSON.stringify(snap);
document.body.appendChild(pre);
`ships ${Object.keys(shipMsrp).length} std ${Object.keys(standardSku).length} wb ${Object.keys(warbondSku).length} ccuLines ${ownedCcus.length} pledges ${pledges.length} credit ${snap.storeCredit} units ${snap.pledgeValueUnits}`;
