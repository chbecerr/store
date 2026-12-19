// Day simulation. No DOM or canvas here: the renderer only reads this state.
// Emits `fx` (floating text cues) and `log` (ticker messages) for the view.
import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { buildLayout } from './layout.js';
import {
  getUpgradeMods, laneCounts, moraleSpeed, promoOf, unitPrice, expectedShoppers, deptWeights,
} from './economy.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function createDaySim(game, { orderSpend = 0 } = {}) {
  const C = CONFIG;
  const plan = game.plan;
  const rng = makeRng((game.seed ^ (game.day * 2654435761)) >>> 0);
  const um = getUpgradeMods(game);
  const lanesN = laneCounts(game);
  const layout = buildLayout(game.departments, lanesN.staffed, lanesN.self);
  const staffSpeed = moraleSpeed(game.morale);

  const sim = {
    t: 0,
    duration: C.day.seconds,
    done: false,
    layout,
    rng,
    shoppers: [],
    stockers: [],
    guards: [],
    lanes: [],
    fx: [],
    log: [],
    pendingEvent: null,
    eventLog: [],
    backroom: { ...game.inventory },
    mods: [],
    stats: {
      spawned: 0, served: 0, abandoned: 0, stockouts: 0, lostSales: 0,
      revenue: 0, cogs: 0, unitsByDept: {}, revenueByDept: {}, stockoutsByDept: {},
      thefts: 0, theftCost: 0, caught: 0,
      moodSum: 0, moodCount: 0,
      eventCash: 0, eventShrink: 0, stockPurchases: 0, moraleDelta: 0, repDelta: 0,
      orderSpend,
    },
  };

  // ── Setup ──────────────────────────────────────────────────
  const shelves = [];
  for (const z of layout.zones) {
    const d = C.departments[z.dept];
    z.shelves.forEach((sh, i) => {
      sh.cap = d.shelfCapacity;
      sh.stock = clamp(game.shelfStock[z.dept]?.[i] ?? d.shelfCapacity, 0, d.shelfCapacity);
      sh.claimed = null;
      sh.emptyWarned = false;
      shelves.push(sh);
    });
  }
  sim.shelves = shelves;

  layout.lanes.forEach((ln, i) => {
    sim.lanes.push({
      ...ln,
      staffedBy: ln.kind === 'staffed' && i < plan.cashiers,
      queue: [],
      progress: 0,
      eventClosed: false,
    });
  });
  const isOpen = (lane) => (lane.kind === 'self' || lane.staffedBy) && !lane.eventClosed;

  let nextId = 1;
  for (const dept of game.departments) {
    const z = layout.zoneByDept[dept];
    for (let i = 0; i < (plan.stockers[dept] || 0); i++) {
      sim.stockers.push({
        id: nextId++, kind: 'stocker', dept, zone: dept,
        x: z.cage.x + rng.range(-1, 1), y: z.cage.y + 1 + i, path: [], state: 'idle',
        timer: rng.range(0, 0.5), carry: 0, shelf: null, aisleJ: rng.range(-0.5, 0.5),
      });
    }
  }
  for (let i = 0; i < plan.security; i++) {
    sim.guards.push({
      id: nextId++, kind: 'guard', zone: null,
      x: 60 + i * 12, y: layout.corridorY, path: [], state: 'patrol', timer: rng.range(0, 2),
      target: null, aisleJ: rng.range(-0.5, 0.5),
    });
  }

  // Arrival curve
  const openSeconds = sim.duration * C.day.doorsCloseAt;
  const curve = (u) => {
    const c = C.traffic.curve;
    let v = c.base;
    for (const p of c.peaks) v += p.height * Math.exp(-(((u - p.at) / p.width) ** 2));
    return v;
  };
  let curveIntegral = 0;
  for (let i = 0; i < 200; i++) curveIntegral += curve((i + 0.5) / 200) / 200;
  const expectedTotal = expectedShoppers(game, plan) * rng.range(0.92, 1.08);
  sim.expectedShoppers = Math.round(expectedTotal);
  const baseWeights = deptWeights(game, plan);
  let spawnAcc = 0;
  let burstQueue = 0, burstTimer = 0;

  // Event schedule
  const [eMin, eMax] = C.eventsPerDay;
  const eventCount = rng.int(eMin, eMax);
  const eventTimes = [];
  let tries = 0;
  while (eventTimes.length < eventCount && tries++ < 200) {
    const u = rng.range(C.eventWindow[0], C.eventWindow[1]);
    if (eventTimes.every((e) => Math.abs(e - u) >= C.eventMinGap)) eventTimes.push(u);
  }
  eventTimes.sort((a, b) => a - b);
  sim.eventTimes = eventTimes.map((u) => u * sim.duration);
  const usedEvents = new Set();

  // ── Helpers ────────────────────────────────────────────────
  const say = (text, kind = 'info') => sim.log.push({ t: sim.t, text, kind });
  const fx = (text, x, y, kind = 'info') => sim.fx.push({ text, x, y, kind, t: sim.t });

  function liveMods() {
    const m = { spawnMult: 1, checkoutMult: 1, theftMult: 1, patienceMult: 1, moodRate: 0, closeLanes: 0, demand: {}, restock: {} };
    for (const mod of sim.mods) {
      for (const [k, v] of Object.entries(mod)) {
        if (k === 'until' || k === 'duration') continue;
        if (k === 'demand' || k === 'restock') {
          for (const [d, x] of Object.entries(v)) m[k][d] = (m[k][d] ?? 1) * x;
        } else if (k === 'moodRate' || k === 'closeLanes') m[k] += v;
        else m[k] *= v;
      }
    }
    return m;
  }

  // Manhattan route through aisles: zone side aisle -> main corridor -> target aisle.
  function route(e, tx, ty, toZone) {
    const pts = [];
    const cy = layout.corridorY + rng.range(-1.2, 1.2);
    const j = e.aisleJ || 0;
    const aisle = (zone, x1, x2) => {
      let best = 0, bd = Infinity;
      for (const a of layout.zoneByDept[zone].aisles) {
        const d = Math.abs(x1 - a) + Math.abs(a - x2);
        if (d < bd) { bd = d; best = a; }
      }
      return best + j;
    };
    if (e.zone && e.zone === toZone) {
      const a = aisle(e.zone, e.x, tx);
      if (Math.abs(e.y - ty) < 0.5) pts.push({ x: tx, y: ty });
      else pts.push({ x: a, y: e.y }, { x: a, y: ty }, { x: tx, y: ty });
      return pts;
    }
    let cx = e.x;
    if (e.zone) {
      cx = aisle(e.zone, e.x, toZone ? layout.zoneByDept[toZone].x : tx);
      pts.push({ x: cx, y: e.y }, { x: cx, y: cy });
    } else pts.push({ x: e.x, y: cy });
    if (toZone) {
      const a = aisle(toZone, cx, tx);
      pts.push({ x: a, y: cy }, { x: a, y: ty }, { x: tx, y: ty });
    } else pts.push({ x: tx, y: cy }, { x: tx, y: ty });
    return pts;
  }

  function moveAlong(e, dt, speed) {
    let d = speed * dt;
    while (d > 0 && e.path.length) {
      const p = e.path[0];
      const dx = p.x - e.x, dy = p.y - e.y;
      const len = Math.hypot(dx, dy);
      if (len <= d) { e.x = p.x; e.y = p.y; e.path.shift(); d -= len; }
      else { e.x += (dx / len) * d; e.y += (dy / len) * d; d = 0; }
    }
    return e.path.length === 0;
  }

  function moveToward(e, p, dt, speed) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const len = Math.hypot(dx, dy);
    const d = speed * dt;
    if (len <= d) { e.x = p.x; e.y = p.y; return true; }
    e.x += (dx / len) * d; e.y += (dy / len) * d;
    return false;
  }

  // ── Shoppers ──────────────────────────────────────────────
  function spawnShopper(boost) {
    const S = C.shopper;
    const um2 = liveMods();
    const thief = rng.chance(C.theft.baseChance * um.theftMult * um2.theftMult);
    const depts = game.departments;
    const weights = depts.map((d) => baseWeights[d] * (um2.demand[d] ?? 1) * (thief ? C.departments[d].theftRisk : 1));
    const n = thief ? rng.int(...C.theft.itemsPerThief) : rng.int(...C.traffic.itemsPerShopper);
    const list = [];
    for (let i = 0; i < n; i++) {
      const dept = depts[rng.weighted(weights)];
      const d = C.departments[dept];
      const zone = layout.zoneByDept[dept];
      const shelf = zone.shelves[rng.int(0, zone.shelves.length - 1)];
      list.push({ dept, shelf, qty: rng.int(d.qty[0], d.qty[1]), ax: shelf.x + rng.range(1, shelf.w - 1) });
    }
    list.sort((a, b) => depts.indexOf(a.dept) - depts.indexOf(b.dept) || a.shelf.idx - b.shelf.idx);
    const s = {
      id: nextId++, kind: 'shopper', thief, boost: !!boost,
      x: layout.entrance.x + rng.range(-2.5, 2.5), y: layout.entrance.y, zone: null,
      path: [], speed: rng.range(...S.speed), mood: rng.range(...S.startMood),
      patience: rng.range(...S.patience), list, cart: {}, units: 0, value: 0, cost: 0,
      state: 'walk', onArrive: null, timer: 0, wait: 0, lane: null, aisleJ: rng.range(-0.7, 0.7),
      hue: rng.int(0, 5), gone: false,
    };
    sim.shoppers.push(s);
    sim.stats.spawned++;
    nextTarget(s);
  }

  function nextTarget(s) {
    if (s.list.length) {
      const it = s.list[0];
      s.path = route(s, it.ax, it.shelf.accessY, it.dept);
      s.onArrive = 'browse';
      s.state = 'walk';
    } else if (s.units > 0 && !s.thief) {
      joinLine(s);
    } else {
      leave(s);
    }
  }

  function leave(s) {
    s.path = route(s, layout.exit.x, layout.corridorY + 10, null);
    s.path.push({ x: layout.exit.x, y: layout.exit.y + 2 });
    s.onArrive = 'gone';
    s.state = 'leaving';
    s.zone = null;
    if (s.thief && s.units > 0) maybeCatch(s);
  }

  function recordMood(s) {
    if (s.thief) return;
    sim.stats.moodSum += clamp(s.mood, 0, 100);
    sim.stats.moodCount++;
  }

  function browseDone(s) {
    const it = s.list.shift();
    const d = C.departments[it.dept];
    const sh = it.shelf;
    s.zone = it.dept;
    if (!s.thief && !rng.chance(d.buyChance)) { nextTarget(s); return; }
    const price = unitPrice(plan, it.dept);
    if (sh.stock <= 0) {
      s.mood += C.shopper.stockoutMood;
      sim.stats.stockouts++;
      sim.stats.stockoutsByDept[it.dept] = (sim.stats.stockoutsByDept[it.dept] || 0) + 1;
      sim.stats.lostSales += price * it.qty;
      fx('Out of stock!', s.x, s.y - 2, 'bad');
      if (!sh.emptyWarned) { sh.emptyWarned = true; say(`${d.name} shelf ${sh.idx + 1} is empty!`, 'bad'); }
    } else {
      const q = Math.min(it.qty, sh.stock);
      sh.stock -= q;
      if (q < it.qty) s.mood += C.shopper.stockoutMood / 2;
      const c = s.cart[it.dept] || (s.cart[it.dept] = { units: 0, value: 0, cost: 0 });
      c.units += q; c.value += price * q; c.cost += d.unitCost * q;
      s.units += q; s.value += price * q; s.cost += d.unitCost * q;
      const pm = (plan.prices[it.dept] ?? 1) * promoOf(plan, it.dept).priceMult;
      s.mood += (1 - pm) * C.shopper.priceMood + promoOf(plan, it.dept).mood;
    }
    nextTarget(s);
  }

  function openLanes() { return sim.lanes.filter(isOpen); }

  function joinLine(s) {
    const lanes = openLanes();
    if (!lanes.length) {
      say('No registers open! A shopper left their cart.', 'bad');
      abandon(s, 'No registers!');
      return;
    }
    let best = null, bestScore = Infinity;
    for (const ln of lanes) {
      const score = ln.queue.length + (ln.kind === 'self' ? 0.6 : 0) + Math.abs(ln.x - s.x) * 0.015 + rng.range(0, 0.3);
      if (score < bestScore) { bestScore = score; best = ln; }
    }
    best.queue.push(s);
    s.lane = best;
    s.path = route(s, best.x, layout.corridorY, null);
    s.zone = null;
    s.onArrive = 'queue';
    s.state = 'toLine';
  }

  function returnCart(s) {
    for (const [dept, c] of Object.entries(s.cart)) sim.backroom[dept] += c.units;
    s.cart = {}; s.units = 0; s.value = 0; s.cost = 0;
  }

  function abandon(s, label = 'Gave up!') {
    if (s.lane) s.lane.queue.splice(s.lane.queue.indexOf(s), 1);
    s.lane = null;
    sim.stats.abandoned++;
    sim.stats.lostSales += s.value;
    returnCart(s);
    s.mood += C.shopper.abandonMood;
    fx(label, s.x, s.y - 2, 'bad');
    leave(s);
  }

  function completeSale(s, lane, quiet) {
    const st = sim.stats;
    st.revenue += s.value; st.cogs += s.cost; st.served++;
    for (const [dept, c] of Object.entries(s.cart)) {
      st.unitsByDept[dept] = (st.unitsByDept[dept] || 0) + c.units;
      st.revenueByDept[dept] = (st.revenueByDept[dept] || 0) + c.value;
    }
    if (quiet) return;
    if (s.wait < C.shopper.queueGrace) s.mood += C.shopper.fastCheckoutMood;
    fx(`+$${Math.round(s.value)}`, lane.x, lane.y - 4, 'money');
    s.cart = {}; s.units = 0;
    s.lane = null;
    s.zone = null;
    s.state = 'leaving';
    s.onArrive = 'gone';
    const yOut = lane.y + 5 + rng.range(-0.8, 0.8);
    s.path = [
      { x: lane.x, y: lane.y + 1.5 }, { x: lane.x, y: yOut },
      { x: layout.exit.x, y: yOut }, { x: layout.exit.x, y: layout.exit.y + 2 },
    ];
  }

  function maybeCatch(s) {
    if (!sim.guards.length) return;
    const p = 1 - Math.pow(1 - C.security.catchChancePerGuard, sim.guards.length);
    if (!rng.chance(p)) return;
    let best = null, bd = Infinity;
    for (const g of sim.guards) {
      if (g.state === 'chase') continue;
      const d = dist(g, s);
      if (d < bd) { bd = d; best = g; }
    }
    if (best) { best.state = 'chase'; best.target = s; best.path = []; fx('!', best.x, best.y - 2, 'bad'); }
  }

  function updateShopper(s, dt, m) {
    if (m.moodRate) s.mood += m.moodRate * dt;
    switch (s.state) {
      case 'walk':
      case 'toLine':
      case 'leaving': {
        if (moveAlong(s, dt, s.speed)) {
          if (s.onArrive === 'browse') { s.state = 'browsing'; s.timer = rng.range(...C.shopper.browse); }
          else if (s.onArrive === 'queue') { s.state = 'queued'; }
          else if (s.onArrive === 'gone') {
            if (s.thief && s.units > 0) {
              sim.stats.thefts += s.units;
              sim.stats.theftCost += s.cost;
              fx('Shoplifted!', s.x, s.y - 4, 'bad');
              say(`A shoplifter got away with $${Math.round(s.value)} of goods.`, 'bad');
            }
            recordMood(s);
            s.gone = true;
          }
        }
        if (s.state === 'toLine') s.wait += dt * 0.5;
        break;
      }
      case 'browsing':
        s.timer -= dt;
        if (s.timer <= 0) browseDone(s);
        break;
      case 'queued':
        break; // handled by lane update
    }
  }

  // ── Lanes ──────────────────────────────────────────────────
  function updateLanes(dt, m) {
    // Event-closed lanes: close the first N open staffed lanes.
    let toClose = m.closeLanes;
    for (const ln of sim.lanes) {
      const wasClosed = ln.eventClosed;
      ln.eventClosed = false;
      if (toClose > 0 && ln.kind === 'staffed' && ln.staffedBy) { ln.eventClosed = true; toClose--; }
      if (ln.eventClosed && !wasClosed && ln.queue.length) {
        const q = ln.queue.splice(0);
        ln.progress = 0;
        for (const s of q) { s.lane = null; s.state = 'walk'; joinLine(s); }
      }
    }
    const speed = staffSpeed * um.checkoutMult * m.checkoutMult;
    for (const ln of sim.lanes) {
      const q = ln.queue;
      for (let i = 0; i < q.length; i++) {
        const s = q[i];
        if (s.state !== 'queued') continue;
        const slot = { x: ln.x, y: ln.y - 1.5 - i * C.checkout.queueSpacing };
        moveToward(s, slot, dt, s.speed * 0.8);
      }
      const front = q[0];
      if (front && front.state === 'queued' && dist(front, { x: ln.x, y: ln.y - 1.5 }) < 0.4) {
        const mult = ln.kind === 'self' ? C.checkout.selfCheckoutMult : 1;
        const need = (C.checkout.serviceBase + C.checkout.perItem * front.units) * mult;
        ln.progress += dt * (ln.kind === 'self' ? um.checkoutMult : speed);
        ln.serving = front;
        ln.need = need;
        if (ln.progress >= need) {
          q.shift();
          ln.progress = 0;
          ln.serving = null;
          completeSale(front, ln);
        }
      } else {
        ln.serving = null;
      }
      // Waiting & patience (everyone not being served)
      for (let i = q.length - 1; i >= 0; i--) {
        const s = q[i];
        if (s === ln.serving || s.state !== 'queued') continue;
        s.wait += dt;
        if (s.wait > C.shopper.queueGrace) s.mood += C.shopper.queueMoodPerSec * dt;
        if (s.wait > s.patience * m.patienceMult) abandon(s);
      }
    }
  }

  // ── Stockers ──────────────────────────────────────────────
  function updateStocker(k, dt, m) {
    const d = C.departments[k.dept];
    const z = layout.zoneByDept[k.dept];
    const deptRestock = m.restock[k.dept] ?? 1;
    const speed = C.stocker.speed * staffSpeed;
    if (deptRestock === 0) { k.paused = true; return; }
    k.paused = false;
    switch (k.state) {
      case 'idle': {
        k.timer -= dt;
        if (k.timer > 0) return;
        k.timer = 0.4;
        let best = null, bestRatio = C.stocker.lowThreshold;
        for (const sh of z.shelves) {
          if (sh.claimed) continue;
          const r = sh.stock / sh.cap;
          if (r < bestRatio) { bestRatio = r; best = sh; }
        }
        if (best && sim.backroom[k.dept] > 0) {
          best.claimed = k;
          k.shelf = best;
          k.path = route(k, z.cage.x, z.cage.y + 1, k.dept);
          k.state = 'toCage';
        } else if (best && sim.backroom[k.dept] <= 0 && !z.outWarned) {
          z.outWarned = true;
          say(`${d.name} backroom is empty. Order more tomorrow!`, 'bad');
        }
        break;
      }
      case 'toCage':
        if (moveAlong(k, dt, speed)) {
          const need = k.shelf.cap - k.shelf.stock;
          const take = Math.min(d.carry, sim.backroom[k.dept], need);
          if (take <= 0) { k.shelf.claimed = null; k.shelf = null; k.state = 'idle'; return; }
          sim.backroom[k.dept] -= take;
          k.carry = take;
          k.path = route(k, k.shelf.x + rng.range(2, k.shelf.w - 2), k.shelf.accessY, k.dept);
          k.state = 'toShelf';
        }
        break;
      case 'toShelf':
        if (moveAlong(k, dt, speed)) { k.state = 'restock'; k.timer = 0; }
        break;
      case 'restock': {
        k.timer += dt * staffSpeed * um.restockMult * deptRestock;
        const per = C.stocker.restockPerUnit;
        while (k.timer >= per && k.carry > 0 && k.shelf.stock < k.shelf.cap) {
          k.timer -= per; k.carry--; k.shelf.stock++;
        }
        if (k.carry <= 0 || k.shelf.stock >= k.shelf.cap) {
          if (k.carry > 0) { sim.backroom[k.dept] += k.carry; k.carry = 0; }
          k.shelf.emptyWarned = false;
          k.shelf.claimed = null;
          k.shelf = null;
          k.state = 'idle';
          k.timer = 0.2;
        }
        break;
      }
    }
  }

  // ── Security ──────────────────────────────────────────────
  function updateGuard(g, dt) {
    if (g.state === 'chase') {
      const s = g.target;
      if (!s || s.gone || s.units <= 0) { g.state = 'patrol'; g.target = null; g.timer = 0.5; g.path = []; return; }
      if (moveToward(g, s, dt, C.security.chaseSpeed) || dist(g, s) < 1.4) {
        sim.stats.caught++;
        fx('Caught!', s.x, s.y - 3, 'good');
        say('Security stopped a shoplifter at the door.', 'good');
        returnCart(s);
        g.state = 'patrol'; g.target = null; g.timer = 1; g.path = [];
        g.zone = null;
      }
      return;
    }
    if (g.path.length) {
      if (moveAlong(g, dt, C.security.speed)) g.timer = rng.range(...C.security.patrolPause);
      return;
    }
    g.timer -= dt;
    if (g.timer > 0) return;
    // Pick a patrol point: corridor or a department aisle.
    if (rng.chance(0.5) || !layout.zones.length) {
      g.path = route(g, rng.range(10, 110), layout.corridorY + rng.range(-1, 1), null);
      g.nextZone = null;
    } else {
      const z = rng.pick(layout.zones);
      const sh = rng.pick(z.shelves);
      g.path = route(g, sh.x + rng.range(1, sh.w - 1), sh.accessY, z.dept);
      g.nextZone = z.dept;
    }
    g.zone = g.nextZone; // route() used the start zone; from now on we are headed into nextZone
  }

  // ── Events ─────────────────────────────────────────────────
  function pickEvent() {
    const pool = C.events.filter((e) => !usedEvents.has(e.id) && (!e.dept || e.dept === 'any' || game.departments.includes(e.dept)));
    if (!pool.length) return null;
    const def = pool[rng.weighted(pool.map((e) => e.weight ?? 1))];
    usedEvents.add(def.id);
    let dept = def.dept && def.dept !== 'any' ? def.dept : null;
    if (def.dept === 'any') {
      const ws = game.departments.map((d) => (def.deptWeight ? C.departments[d][def.deptWeight] : 1));
      dept = game.departments[rng.weighted(ws)];
    }
    const vars = { dept: dept ? C.departments[dept].name : '' };
    if (def.id === 'flashDeal' || def.choices.some((c) => c.effects?.buyStock)) {
      const d = C.departments[dept];
      vars.units = d.flashDealUnits;
      const bs = def.choices.find((c) => c.effects?.buyStock).effects.buyStock;
      vars.costNum = Math.round(d.flashDealUnits * d.unitCost * bs.costMult);
      vars.cost = `$${vars.costNum.toLocaleString()}`;
    }
    const fmt = (str) => (str || '').replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
    return {
      id: def.id, title: def.title, icon: def.icon, dept, vars,
      text: fmt(def.text),
      choices: def.choices.map((c) => ({
        label: fmt(c.label), hint: fmt(c.hint),
        disabled: (c.needs === 'security' && plan.security === 0) ? 'No security on shift'
          : (c.needsCash && game.cash + sim.stats.revenue + sim.stats.eventCash - sim.stats.stockPurchases < (vars.costNum || 0)) ? 'Not enough cash'
          : null,
        def: c,
      })),
    };
  }

  function applyEffects(fxs, ev) {
    const st = sim.stats;
    if (fxs.cash) st.eventCash += fxs.cash;
    if (fxs.morale) st.moraleDelta += fxs.morale;
    if (fxs.rep) st.repDelta += fxs.rep;
    if (fxs.shrink) st.eventShrink += fxs.shrink;
    if (fxs.mood) for (const s of sim.shoppers) s.mood += fxs.mood;
    if (fxs.burst) { burstQueue += fxs.burst; }
    if (fxs.spoil && ev.dept) {
      const lost = Math.floor(sim.backroom[ev.dept] * fxs.spoil);
      sim.backroom[ev.dept] -= lost;
      st.eventShrink += lost * C.departments[ev.dept].unitCost;
    }
    if (fxs.buyStock && ev.dept) {
      sim.backroom[ev.dept] += ev.vars.units;
      st.stockPurchases += ev.vars.costNum;
    }
    if (fxs.mods) sim.mods.push({ ...fxs.mods, until: sim.t + (fxs.mods.duration || 20) });
  }

  sim.resolveEvent = (index) => {
    const ev = sim.pendingEvent;
    if (!ev) return null;
    const ch = ev.choices[index];
    if (!ch || ch.disabled) return null;
    let text, effects;
    if (ch.def.outcomes) {
      const o = ch.def.outcomes[rng.weighted(ch.def.outcomes.map((x) => x.p))];
      text = o.text; effects = o.effects;
    } else {
      text = ch.def.result || 'Done.'; effects = ch.def.effects || {};
    }
    applyEffects(effects, ev);
    sim.eventLog.push({ title: ev.title, icon: ev.icon, choice: ch.label, result: text });
    sim.pendingEvent = null;
    say(`${ev.title}: ${text}`, 'event');
    return text;
  };

  // ── Main step ──────────────────────────────────────────────
  sim.step = (dt) => {
    if (sim.done || sim.pendingEvent) return;
    sim.t += dt;
    sim.mods = sim.mods.filter((m) => m.until > sim.t);
    const m = liveMods();

    // Arrivals
    if (sim.t < openSeconds) {
      const u = sim.t / openSeconds;
      const rate = expectedTotal * curve(u) / (curveIntegral * openSeconds) * m.spawnMult;
      spawnAcc += rate * dt * rng.range(0.6, 1.4);
      while (spawnAcc >= 1) { spawnAcc -= 1; spawnShopper(); }
      if (burstQueue > 0) {
        burstTimer -= dt;
        if (burstTimer <= 0) { burstQueue--; burstTimer = 0.18; spawnShopper(true); }
      }
    } else if (!sim.doorsClosed) {
      sim.doorsClosed = true;
      burstQueue = 0;
      say('Doors are closed. Finishing up the last shoppers.', 'info');
    }

    // Events
    if (sim.eventTimes.length && sim.t >= sim.eventTimes[0]) {
      sim.eventTimes.shift();
      const ev = pickEvent();
      if (ev) { sim.pendingEvent = ev; return; }
    }

    for (const s of sim.shoppers) updateShopper(s, dt, m);
    updateLanes(dt, m);
    for (const k of sim.stockers) updateStocker(k, dt, m);
    for (const g of sim.guards) updateGuard(g, dt);
    sim.shoppers = sim.shoppers.filter((s) => !s.gone);

    if (sim.t >= sim.duration) finish();
  };

  function finish() {
    // Stragglers: carts get rung up by the closing crew; thieves slip out.
    for (const s of sim.shoppers) {
      if (s.thief && s.units > 0) { sim.stats.thefts += s.units; sim.stats.theftCost += s.cost; }
      else if (s.units > 0) completeSale(s, null, true);
    }
    sim.shoppers = [];
    for (const ln of sim.lanes) ln.queue = [];
    sim.done = true;
  }

  // ── Read-only helpers for the HUD ─────────────────────────
  sim.clock = () => {
    const { openHour, closeHour } = C.day;
    const h = openHour + (closeHour - openHour) * Math.min(1, sim.t / sim.duration);
    const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    const ampm = hh >= 12 ? 'PM' : 'AM';
    const h12 = ((hh + 11) % 12) + 1;
    return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
  };
  sim.liveSatisfaction = () => {
    let sum = sim.stats.moodSum, n = sim.stats.moodCount;
    for (const s of sim.shoppers) if (!s.thief) { sum += clamp(s.mood, 0, 100); n++; }
    return n ? Math.round(sum / n) : null;
  };
  sim.liveMods = liveMods;

  return sim;
}
