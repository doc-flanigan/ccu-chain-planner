// RSI live price check for every BUY step of a plan. Read-only: it only queries prices.
// solve.js writes rsi_verify.snippet.js = `const STEPS = [...]` + this file.
// Run it with Claude in Chrome javascript_tool on a robertsspaceindustries.com tab where the user is
// signed in (the Pledge Store page is fine). It writes its report into the page as a <pre>; read it
// with get_page_text (javascript_tool return values are truncated around 1,000 characters).
// STEPS rows: [label, fromShip, toShip, 'std' | 'wb', expectedUpgradePriceUsd]
const ENDPOINTS = ['/pledge-store/api/upgrade/v2/graphql'];
const seenGql = performance.getEntriesByType('resource').map((e) => e.name.split('?')[0]).filter((n) => /graphql/.test(n));
for (const n of seenGql) if (!ENDPOINTS.includes(n)) ENDPOINTS.push(n);
let URL_ = null;
const post = async (op, query, variables) => {
  const tryOne = async (u) => {
    const r = await fetch(u, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify([{ operationName: op, variables, query }]) });
    const j = await r.json();
    return Array.isArray(j) ? j[0] : j;
  };
  if (URL_) return tryOne(URL_);
  let last = null;
  for (const u of ENDPOINTS) {
    try { const d = await tryOne(u); if (d && d.data) { URL_ = u; return d; } last = d; } catch (e) { last = { errors: [String(e)] }; }
  }
  return last;
};
const out = [];
try {
  const init = await post('initShipUpgrade', 'query initShipUpgrade { ships { id name msrp skus { id title available price } } }', {});
  if (!init || init.errors || !init.data) throw new Error('initShipUpgrade failed: ' + JSON.stringify(init && (init.errors || init)).slice(0, 200) + ' (open Pledge Store > All Products > Upgrades once, then rerun)');
  const ships = init.data.ships;
  const norm = (s) => (s || '').trim().toLowerCase();
  const ALIAS = { blade: 'vanduul blade', glaive: 'vanduul glaive' };
  const idByName = {};
  ships.forEach((s) => { idByName[norm(s.name)] = s.id; });
  const idOf = (n) => idByName[norm(n)] ?? idByName[ALIAS[norm(n)]];
  const nameById = Object.fromEntries(ships.map((s) => [s.id, s.name.trim()]));
  const title = {};
  ships.forEach((s) => (s.skus || []).forEach((k) => { title[k.id] = k.title || ''; }));
  const FQ = 'query filterShips($fromId: Int, $toId: Int, $fromFilters: [FilterConstraintValues], $toFilters: [FilterConstraintValues]) { from(to: $toId, filters: $fromFilters) { ships { id } } to(from: $fromId, filters: $toFilters) { ships { id skus { id price upgradePrice unlimitedStock showStock available availableStock } } } }';
  const res = {};
  const lowestId = ships.slice().sort((a, b) => a.msrp - b.msrp)[0].id; // cheapest ship: lists every warbond on sale
  const fromIds = [...new Set([lowestId].concat(STEPS.map((s) => idOf(s[1]))).filter((x) => x != null))];
  for (const fid of fromIds) {
    const d = await post('filterShips', FQ, { fromId: fid, fromFilters: [], toFilters: [] });
    res[fid] = d && d.data && d.data.to ? d.data.to.ships : null;
    await new Promise((z) => setTimeout(z, 350)); // be gentle with RSI
  }
  let total = 0, wbt = 0, bad = 0;
  for (const [lab, from, to, type, exp] of STEPS) {
    const fid = idOf(from), tid = idOf(to);
    if (fid == null || tid == null) { bad++; out.push(`${lab} | ${from} > ${to} | NAME NOT FOUND ON RSI`); continue; }
    const t = (res[fid] || []).find((s) => s.id === tid);
    if (!t) { bad++; out.push(`${lab} | ${from} > ${to} | NOT OFFERED`); continue; }
    const offers = (t.skus || []).map((k) => ({ t: title[k.id] || '?', up: k.upgradePrice / 100, av: k.available, stock: k.unlimitedStock ? 'unl' : k.availableStock }));
    const m = offers.filter((o) => (type === 'wb' ? /warbond/i.test(o.t) : /^standard/i.test(o.t)));
    const best = m.length ? Math.min(...m.map((o) => o.up)) : null;
    const ok = best === exp;
    if (!ok) bad++;
    total += best || 0; if (type === 'wb') wbt += best || 0;
    out.push(`${lab} | ${from} > ${to} | ${type} plan $${exp} | RSI $${best} | ${ok ? 'OK' : 'MISMATCH'} | ${offers.map((o) => o.t.replace(' Edition', '') + ' $' + o.up + (o.av ? '' : ' (n/a)') + ' stock ' + o.stock).join(', ')}`);
  }
  const wbs = [];
  (res[lowestId] || []).forEach((s) => (s.skus || []).forEach((k) => { if (/warbond/i.test(title[k.id] || '')) wbs.push(`${nameById[s.id]} $${k.price / 100}`); }));
  out.unshift(`checked ${new Date().toISOString()} via ${URL_} | buy steps ${STEPS.length} | mismatches ${bad} | total $${total} | warbond $${wbt}`, `WARBONDS ON SALE NOW (${wbs.length}): ${wbs.join(', ')}`);
} catch (e) { out.push('ERROR ' + e.message); }
document.body.innerHTML = '';
const pre = document.createElement('pre');
pre.textContent = '===RSI-VERIFY===\n' + out.join('\n');
document.body.appendChild(pre);
'lines ' + out.length;
