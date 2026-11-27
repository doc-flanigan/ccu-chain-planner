#!/usr/bin/env node
'use strict';
// ccu-chains joint solver.
//
//   node solve.js <snapshot.json> <builds.json> [outDir]
//
// Finds the cheapest SET of CCU chains (one per build) that do not share any owned CCU copy or base
// pledge, under the user's rules. Writes plan.json, plan.md (chains, carts, apply checklist) and
// rsi_verify.snippet.js (paste into a Chrome tab on robertsspaceindustries.com to check live prices).
//
// Graph: ships are nodes. Edges:
//   buy-standard X->Y  cost = standardSku[Y] - msrp[X]        (only if > 0 and X not blacklisted)
//   buy-warbond  X->Y  cost = warbondSku[Y].price - msrp[X]   (only if > 0 and X not blacklisted)
//   owned        X->Y  cost 0, capacity = usable copies (non-giftable copies used before giftable ones)
// Objective, lexicographic: econ (base value + new money), then money, then irreducible warbond cash,
// then number of giftable owned CCUs consumed. Base value = ship msrp for tokens, 0 for referral
// pledges (they can never be melted or sold, so they are "free").
// Joint optimum: conflict-based search over per-build shortest paths (exact).
//
// Default rules (see SKILL.md; builds.json can relax some): Force Exclude lines are never used; owned CCUs whose pledge value is
// above their msrp step are never used (break-even is fine); keep pledges are never bases;
// reservedCcuPids are never used; non-giftable CCUs ARE usable.

const fs = require('fs');
const path = require('path');

const [, , SNAP_PATH, BUILDS_PATH, OUT_ARG] = process.argv;
if (require.main === module && (!SNAP_PATH || !BUILDS_PATH)) {
  console.error('usage: node solve.js <snapshot.json> <builds.json> [outDir]');
  process.exit(2);
}

const ALIAS = { 'Vanduul Blade': 'Blade', 'Vanduul Glaive': 'Glaive' };
const storeName = (s) => (s in ALIAS ? ALIAS[s] : s);

// lexicographic scalarization: econ, money, wirr, gift. Fits comfortably in a double.
const sc = (econ, money, wirr, gift) => Math.round(econ * 100) * 1e9 + Math.round(money * 100) * 1e3 + Math.round(wirr) * 10 + gift;

class MinHeap {
  constructor(cmp) { this.a = []; this.cmp = cmp; }
  get size() { return this.a.length; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (this.cmp(a[i], a[p]) < 0) { [a[i], a[p]] = [a[p], a[i]]; i = p; } else break; } }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && this.cmp(a[l], a[m]) < 0) m = l; if (r < a.length && this.cmp(a[r], a[m]) < 0) m = r; if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; } }
    return top;
  }
}

function buildModel(snap, cfg) {
  const notes = [];
  const msrp = {}; for (const [k, v] of Object.entries(snap.shipMsrp)) msrp[storeName(k)] = v;
  const std = {}; for (const [k, v] of Object.entries(snap.standardSku)) std[storeName(k)] = v;
  const wb = {}, wbBis = {};
  for (const [k, v] of Object.entries(snap.warbondSku || {})) { wb[storeName(k)] = v.price; wbBis[storeName(k)] = !!v.bis; }
  const black = new Set((snap.blacklistedCcuSources || []).map(storeName));
  const credit = cfg.storeCredit != null ? cfg.storeCredit : snap.storeCredit;
  const keep = new Set(cfg.keepPids || []);
  const reservedCcu = new Set(cfg.reservedCcuPids || []);
  const forceEx = new Set((snap.forceExclude || []).map((f) => storeName(f.from) + '|' + storeName(f.to)));

  // ---- owned CCU edges
  const owned = new Map(); // key -> {key, from, to, gift, pids[]}
  const excluded = [];
  for (const l of snap.ownedCcus) {
    const from = storeName(l.from), to = storeName(l.to);
    if (!(from in msrp) || !(to in msrp)) { excluded.push({ from, to, pids: l.pledgeIds, why: 'ship missing from price list' }); continue; }
    const step = msrp[to] - msrp[from];
    if (!cfg.allowForceExclude && forceEx.has(from + '|' + to)) { excluded.push({ from, to, pids: l.pledgeIds, why: 'Force Exclude list' }); continue; }
    if (l.reserved) { excluded.push({ from, to, pids: l.pledgeIds, why: 'reserved in snapshot' }); continue; }
    if (!cfg.allowNegativeValueCcus && l.pledgeValue != null && l.pledgeValue > step) {
      excluded.push({ from, to, pids: l.pledgeIds, why: step <= 0 ? `target is not worth more than source (step $${step}), pledge $${l.pledgeValue}` : `negative value: pledge $${l.pledgeValue} > step $${step}` });
      continue;
    }
    if (l.pledgeValue == null) notes.push(`no pledge value for owned ${from} > ${to}; assumed not negative`);
    const pids = l.pledgeIds.filter((p) => !reservedCcu.has(p));
    if (pids.length < l.pledgeIds.length) excluded.push({ from, to, pids: l.pledgeIds.filter((p) => reservedCcu.has(p)), why: 'reservedCcuPids' });
    if (!pids.length) continue;
    const gift = !!l.giftable;
    const key = `own:${from}|${to}|${gift ? 'g' : 'ng'}`;
    if (!owned.has(key)) owned.set(key, { key, from, to, gift, pids: [], pledgeValue: l.pledgeValue });
    owned.get(key).pids.push(...pids);
  }

  // ---- nodes and edges
  const nodes = new Set(Object.keys(msrp));
  const edgesFrom = new Map();
  for (const n of nodes) edgesFrom.set(n, []);
  const add = (e) => { e.sc = sc(e.econ, e.money, e.wirr, e.gift); edgesFrom.get(e.from).push(e); };
  const stdCands = Object.keys(std).filter((b) => b in msrp && std[b] === msrp[b] && !black.has(b));
  function maxB(price) { // highest-msrp standard ship cheaper than a warbond price (credit stepping stone)
    let best = null;
    for (const b of stdCands) { const m = msrp[b]; if (m < price && (!best || m > best.m || (m === best.m && b < best.b))) best = { b, m }; }
    return best;
  }
  for (const x of nodes) {
    if (black.has(x)) continue;
    const mx = msrp[x];
    for (const [y, p] of Object.entries(std)) {
      if (y === x || !(y in msrp)) continue;
      const c = p - mx; if (c <= 0) continue;
      add({ from: x, to: y, type: 'buy-standard', cost: c, econ: c, money: c, wirr: 0, gift: 0 });
    }
    for (const [y, p] of Object.entries(wb)) {
      if (y === x || !(y in msrp)) continue;
      const c = p - mx; if (c <= 0) continue;
      const mb = maxB(p);
      let wirr = c, ins = null;
      if (mb && mb.m > mx) { wirr = p - mb.m; ins = mb.b; }
      add({ from: x, to: y, type: 'buy-warbond', cost: c, econ: c, money: c, wirr, ins, gift: 0, bis: wbBis[y] });
    }
  }
  for (const e of owned.values()) add({ from: e.from, to: e.to, type: 'owned', cost: 0, econ: 0, money: 0, wirr: 0, gift: e.gift ? 1 : 0, key: e.key });

  // ---- bases
  const pledgeByPid = new Map((snap.pledges || []).map((p) => [p.pid, p]));
  const allowedBy = new Map(); // pid -> Set(buildId)
  for (const b of cfg.builds) {
    let pids = [];
    if (b.basePids) pids = b.basePids.slice();
    if (b.baseFilter === 'giftableLtiTokens') {
      pids.push(...(snap.pledges || []).filter((p) => p.kind === 'token' && p.giftable && p.lti).map((p) => p.pid));
    }
    if (b.excludeBasePids) pids = pids.filter((p) => !b.excludeBasePids.includes(p));
    for (const pid of pids) {
      if (keep.has(pid)) continue;
      const p = pledgeByPid.get(pid);
      if (!p) throw new Error(`build ${b.id}: base pledge ${pid} not in snapshot`);
      if (!(storeName(p.ship) in msrp)) { notes.push(`base ${pid} (${p.ship}) has no msrp; skipped`); continue; }
      if (!allowedBy.has(pid)) allowedBy.set(pid, new Set());
      allowedBy.get(pid).add(b.id);
    }
  }
  const classes = new Map(); // cls -> {cls, kind, ship, value, pids, builds:Set}
  for (const [pid, bs] of allowedBy) {
    const p = pledgeByPid.get(pid);
    const ship = storeName(p.ship);
    const kind = p.kind === 'referral' ? 'referral' : 'token';
    const sig = [...bs].sort().join(',');
    const cls = `base:${kind}:${ship}:${sig}`;
    if (!classes.has(cls)) classes.set(cls, { cls, kind, ship, value: kind === 'referral' ? 0 : msrp[ship], pids: [], builds: bs });
    classes.get(cls).pids.push(pid);
  }
  for (const c of classes.values()) c.pids.sort((a, b) => a - b);

  const cap = new Map();
  for (const e of owned.values()) cap.set(e.key, e.pids.length);
  for (const c of classes.values()) cap.set(c.cls, c.pids.length);

  const builds = cfg.builds.map((b) => {
    const target = storeName(b.target);
    if (!(target in msrp)) throw new Error(`build ${b.id}: target ${b.target} has no msrp`);
    return { id: b.id, name: b.name || b.target, target, bases: [...classes.values()].filter((c) => c.builds.has(b.id)) };
  });
  for (const b of builds) if (!b.bases.length) throw new Error(`build ${b.id}: no usable base pledges`);

  return { snap, cfg, msrp, std, wb, black, credit, notes, owned, excluded, nodes, edgesFrom, classes, cap, builds, maxB };
}

function shortestPath(model, build, forbid) {
  const dist = new Map(), prev = new Map(), done = new Set();
  const heap = new MinHeap((a, b) => a.d - b.d);
  for (const b of build.bases) {
    if (forbid.has(b.cls)) continue;
    const d = sc(b.value, 0, 0, 0);
    if (!dist.has(b.ship) || d < dist.get(b.ship)) { dist.set(b.ship, d); prev.set(b.ship, { base: b }); heap.push({ v: b.ship, d }); }
  }
  let found = false;
  while (heap.size) {
    const { v: u, d: du } = heap.pop();
    if (done.has(u) || du !== dist.get(u)) continue;
    if (u === build.target) { found = true; break; }
    done.add(u);
    for (const e of model.edgesFrom.get(u)) {
      if (e.type === 'owned' && forbid.has(e.key)) continue;
      if (done.has(e.to)) continue;
      const nd = du + e.sc;
      const od = dist.get(e.to);
      if (od === undefined || nd < od) { dist.set(e.to, nd); prev.set(e.to, { edge: e }); heap.push({ v: e.to, d: nd }); }
    }
  }
  if (!found) return null;
  const steps = []; let v = build.target, base = null;
  for (;;) { const p = prev.get(v); if (p.base) { base = p.base; break; } steps.push(p.edge); v = p.edge.from; }
  steps.reverse();
  let econ = base.value, money = 0, wirr = 0, gift = 0;
  const resources = [base.cls];
  for (const e of steps) { econ += e.econ; money += e.money; wirr += e.wirr; gift += e.gift; if (e.type === 'owned') resources.push(e.key); }
  return { build: build.id, base, steps, econ, money, wirr, gift, sc: sc(econ, money, wirr, gift), resources };
}

// Conflict-based search: exact joint optimum.
function cbs(model, maxExpand = 2e6) {
  const B = model.builds;
  const keyOf = (forb) => forb.map((s, i) => [...s].sort().map((r) => B[i].id + '>' + r).join('#')).join('|');
  const root = { forb: B.map(() => new Set()) };
  root.paths = B.map((b, i) => shortestPath(model, b, root.forb[i]));
  const bad = root.paths.map((p, i) => (p ? null : B[i].id)).filter(Boolean);
  if (bad.length) return { infeasible: true, why: 'no path at all for build(s) ' + bad.join(', ') };
  root.cost = root.paths.reduce((s, p) => s + p.sc, 0);
  let seq = 0; root.seq = seq++;
  const heap = new MinHeap((a, b) => a.cost - b.cost || a.seq - b.seq);
  heap.push(root);
  const seen = new Set([keyOf(root.forb)]);
  let expanded = 0;
  while (heap.size) {
    const node = heap.pop();
    if (++expanded > maxExpand) return { aborted: true, expanded };
    const use = new Map();
    node.paths.forEach((p, i) => { for (const r of p.resources) { if (!use.has(r)) use.set(r, []); use.get(r).push(i); } });
    let pick = null;
    for (const [r, users] of use) {
      const over = users.length - model.cap.get(r);
      if (over > 0 && (!pick || over > pick.over || (over === pick.over && r < pick.r))) pick = { r, users, over };
    }
    if (!pick) return { node, expanded };
    for (const i of pick.users) {
      const forb = node.forb.map((s, j) => (j === i ? new Set([...s, pick.r]) : s));
      const k = keyOf(forb);
      if (seen.has(k)) continue;
      seen.add(k);
      const np = shortestPath(model, B[i], forb[i]);
      if (!np) continue;
      const paths = node.paths.slice(); paths[i] = np;
      heap.push({ forb, paths, cost: paths.reduce((s, p) => s + p.sc, 0), seq: seq++ });
    }
  }
  return { infeasible: true, why: 'resources too scarce for all builds together', expanded };
}

// Assign concrete pledge ids, and split warbond buys X->Y into X->B (standard, credit) + B->Y (warbond,
// cash) while that lowers cash after credit.
function concretize(model, paths) {
  const nextOwned = new Map(), nextBase = new Map();
  const builds = paths.map((p) => {
    const bc = p.base; const k = nextBase.get(bc.cls) || 0; nextBase.set(bc.cls, k + 1);
    const steps = p.steps.map((e) => {
      const s = { from: e.from, to: e.to, type: e.type, cost: e.cost };
      if (e.type === 'owned') {
        const idx = nextOwned.get(e.key) || 0; nextOwned.set(e.key, idx + 1);
        const o = model.owned.get(e.key);
        s.pledgeId = o.pids[idx]; s.giftable = o.gift; s.pledgeValue = o.pledgeValue;
      }
      if (e.type === 'buy-warbond') { s.ins = e.ins; s.bis = e.bis; }
      return s;
    });
    const b = model.builds.find((x) => x.id === p.build);
    return { build: p.build, name: b.name, target: b.target, base: { pledgeId: bc.pids[k], ship: bc.ship, kind: bc.kind, value: bc.value }, steps };
  });
  const credit = model.credit || 0;
  const tot = () => {
    let S = 0, W = 0;
    for (const b of builds) for (const s of b.steps) { if (s.type === 'buy-standard') S += s.cost; if (s.type === 'buy-warbond') W += s.cost; }
    return { standard: S, warbond: W, money: S + W, creditUsed: Math.min(S, credit), cash: W + Math.max(0, S - credit) };
  };
  for (const b of builds) {
    for (let j = 0; j < b.steps.length; j++) {
      const s = b.steps[j];
      if (s.type !== 'buy-warbond' || !s.ins) continue;
      if (tot().standard >= credit) break;
      const Bs = s.ins;
      const c1 = model.std[Bs] - model.msrp[s.from], c2 = model.wb[s.to] - model.msrp[Bs];
      if (!(c1 > 0 && c2 > 0)) continue;
      b.steps.splice(j, 1, { from: s.from, to: Bs, type: 'buy-standard', cost: c1, inserted: true }, { from: Bs, to: s.to, type: 'buy-warbond', cost: c2, bis: s.bis });
      j++;
    }
  }
  for (const b of builds) {
    b.money = b.steps.reduce((a, s) => a + s.cost, 0);
    b.standard = b.steps.filter((s) => s.type === 'buy-standard').reduce((a, s) => a + s.cost, 0);
    b.warbond = b.steps.filter((s) => s.type === 'buy-warbond').reduce((a, s) => a + s.cost, 0);
    b.econ = b.base.value + b.money;
  }
  const t = tot();
  return { builds, totals: { econ: builds.reduce((a, b) => a + b.econ, 0), ...t, storeCredit: credit } };
}

// one-word hangar search hint: the rarest-looking word of the CCU title
const COMMON = new Set(['mk', 'i', 'ii', 'iv', 'edition', 'constellation', 'cutlass', 'aurora', 'hornet', 'f7c', 'f7a', 'm', 'the', 'of', 'plus']);
function searchWord(from, to) {
  const words = `${to} ${from}`.split(/[\s-]+/).filter((w) => w.length > 2 && !COMMON.has(w.toLowerCase()) && !/^\d/.test(w));
  return words[0] || to.split(' ')[0];
}

function render(model, plan) {
  const L = [];
  const t = plan.totals;
  L.push(`# CCU plan: ${model.snap.account || ''}`.trim(), '');
  L.push(`Snapshot: store ${model.snap.storePricesUtc || '?'} | hangar ${model.snap.hangarUtc || '?'} | credit $${t.storeCredit}`);
  L.push(`Totals: new money $${t.money} (standard $${t.standard}, warbond $${t.warbond}) | econ ${t.econ} | credit used $${t.creditUsed} | cash before tax ~$${t.cash}`, '');
  for (const b of plan.builds) {
    L.push(`## ${b.build}: ${b.name}, $${b.money}`);
    L.push(`Base: ${b.base.ship} pledge #${b.base.pledgeId} (${b.base.kind}${b.base.kind === 'token' ? `, $${b.base.value}` : ''})`);
    b.steps.forEach((s, i) => {
      const what = s.type === 'owned'
        ? `owned CCU #${s.pledgeId}${s.giftable ? ' (GIFTABLE copy)' : ''}${s.pledgeValue != null ? `, pledge $${s.pledgeValue}` : ''}`
        : `BUY ${s.type === 'buy-warbond' ? 'WARBOND' : 'standard'} $${s.cost}${s.bis ? ' (BIS sku)' : ''}${s.inserted ? ' (credit stepping stone)' : ''}`;
      L.push(`${i + 1}. ${s.from} > ${s.to}: ${what}`);
    });
    L.push('');
  }
  // carts
  const stdBuys = [], wbBuys = [];
  for (const b of plan.builds) b.steps.forEach((s, i) => { if (s.type === 'buy-standard') stdBuys.push({ b: b.build, i: i + 1, ...s }); if (s.type === 'buy-warbond') wbBuys.push({ b: b.build, i: i + 1, ...s }); });
  L.push('## Carts (you check out yourself)');
  const group = new Map();
  for (const s of stdBuys) { const k = `${s.from} > ${s.to} $${s.cost}`; group.set(k, (group.get(k) || []).concat(`${s.b}#${s.i}`)); }
  L.push(`Standard order (store credit first, then cash): ${stdBuys.length} items, $${t.standard}`);
  for (const [k, v] of group) L.push(`- ${k} x${v.length}  (${v.join(', ')})`);
  wbBuys.forEach((s, n) => L.push(`Warbond order ${n + 1} (cash only, 1 per order): ${s.from} > ${s.to} $${s.cost}  (${s.b}#${s.i})`));
  L.push('');
  // apply checklist
  L.push('## Apply checklist (one step at a time; you pick the pledge, type your password, click APPLY)');
  let n = 0;
  for (const b of plan.builds) {
    L.push(`### ${b.build}: ${b.name} on #${b.base.pledgeId}`);
    b.steps.forEach((s, i) => {
      n++;
      const src = s.type === 'owned' ? `CCU #${s.pledgeId}` : 'the newly bought CCU';
      L.push(`- [ ] ${n}. (${b.build} ${i + 1}/${b.steps.length}) Upgrade - ${s.from} to ${s.to}: use ${src}; target pledge #${b.base.pledgeId} (currently ${s.from}). Search: "${searchWord(s.from, s.to)}"`);
    });
  }
  L.push('');
  if (model.excluded.length) {
    L.push('## Owned CCUs left out');
    for (const x of model.excluded) L.push(`- ${x.from} > ${x.to} [${x.pids.join(', ')}]: ${x.why}`);
    L.push('');
  }
  if (model.notes.length) { L.push('## Notes'); for (const x of [...new Set(model.notes)]) L.push(`- ${x}`); }
  return L.join('\n');
}

function verifySnippet(plan) {
  const steps = [];
  for (const b of plan.builds) b.steps.forEach((s, i) => { if (s.type !== 'owned') steps.push([`${b.build} ${i + 1}`, s.from, s.to, s.type === 'buy-warbond' ? 'wb' : 'std', s.cost]); });
  const tpl = fs.readFileSync(path.join(__dirname, 'rsi_verify.browser.js'), 'utf8');
  return `const STEPS = ${JSON.stringify(steps)};\n` + tpl;
}

function solve(snap, cfg) {
  const model = buildModel(snap, cfg);
  const r = cbs(model);
  if (!r.node) return { model, error: r };
  return { model, plan: concretize(model, r.node.paths), expanded: r.expanded };
}

if (require.main === module) {
  const snap = JSON.parse(fs.readFileSync(SNAP_PATH, 'utf8'));
  const cfg = JSON.parse(fs.readFileSync(BUILDS_PATH, 'utf8'));
  const out = path.resolve(OUT_ARG || path.dirname(path.resolve(BUILDS_PATH)));
  const { model, plan, error, expanded } = solve(snap, cfg);
  if (error) { console.error('NO PLAN:', JSON.stringify(error)); process.exit(1); }
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan, null, 1));
  const md = render(model, plan);
  fs.writeFileSync(path.join(out, 'plan.md'), md);
  fs.writeFileSync(path.join(out, 'rsi_verify.snippet.js'), verifySnippet(plan));
  console.log(md);
  console.log(`\n(search expanded ${expanded} nodes) wrote plan.json, plan.md, rsi_verify.snippet.js to ${out}`);
}

module.exports = { buildModel, shortestPath, cbs, concretize, solve, render, storeName };
