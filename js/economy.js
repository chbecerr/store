// Planning math and the end-of-day close. Pure functions over game state.
import { CONFIG } from './config.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v) => Math.round(v);

/** Aggregate effects of every owned upgrade. */
export function getUpgradeMods(game) {
  const m = {
    extraLanes: 0, selfKiosks: 0, theftMult: 1, moraleTarget: 0, moraleDaily: 0,
    restockMult: 1, checkoutMult: 1, trafficMult: 1,
  };
  for (const up of CONFIG.upgrades) {
    const level = game.upgrades[up.id] || 0;
    for (let i = 0; i < level; i++) {
      for (const [k, v] of Object.entries(up.effects)) {
        if (k.endsWith('Mult')) m[k] *= v;
        else m[k] += v;
      }
    }
  }
  return m;
}

export function laneCounts(game) {
  const um = getUpgradeMods(game);
  return {
    staffed: Math.min(CONFIG.checkout.maxLanes, CONFIG.checkout.baseLanes + um.extraLanes),
    self: um.selfKiosks,
  };
}

export function moraleSpeed(morale) {
  const M = CONFIG.morale;
  return M.speedAtZero + (M.speedAtFull - M.speedAtZero) * clamp(morale, 0, 100) / 100;
}

export function promoOf(plan, dept) {
  return CONFIG.promotions[plan.promos[dept] || 'none'] || CONFIG.promotions.none;
}

/** Shelf price of one unit in a department, after price setting and promo. */
export function unitPrice(plan, dept) {
  const d = CONFIG.departments[dept];
  return d.basePrice * (plan.prices[dept] ?? 1) * promoOf(plan, dept).priceMult;
}

/** Expected shoppers for the day before random noise and events. */
export function expectedShoppers(game, plan) {
  const T = CONFIG.traffic;
  const um = getUpgradeMods(game);
  const repMult = 1 + (game.reputation - 50) / 100 * T.repEffect;
  let promoTraffic = 0;
  for (const dept of game.departments) promoTraffic += promoOf(plan, dept).traffic;
  return T.baseShoppers * repMult * (1 + promoTraffic) * um.trafficMult;
}

/** Relative weight of each department when a shopper builds a list. */
export function deptWeights(game, plan) {
  const w = {};
  for (const dept of game.departments) {
    const d = CONFIG.departments[dept];
    const p = (plan.prices[dept] ?? 1) * promoOf(plan, dept).priceMult;
    w[dept] = d.demandWeight * Math.pow(p, -d.elasticity) * promoOf(plan, dept).demand;
  }
  return w;
}

/** Rough units a department will sell today, for the order helper. */
export function estimateDemand(game, plan) {
  const shoppers = expectedShoppers(game, plan);
  const [lo, hi] = CONFIG.traffic.itemsPerShopper;
  const items = shoppers * (lo + hi) / 2;
  const w = deptWeights(game, plan);
  const total = Object.values(w).reduce((s, v) => s + v, 0) || 1;
  const out = {};
  for (const dept of game.departments) {
    const d = CONFIG.departments[dept];
    out[dept] = round(items * (w[dept] / total) * d.buyChance * (d.qty[0] + d.qty[1]) / 2);
  }
  return out;
}

export function totalStockers(plan) {
  return Object.values(plan.stockers).reduce((s, v) => s + v, 0);
}

export function wageCost(plan) {
  const E = CONFIG.economy;
  const lvl = E.wageLevels[plan.wage] || E.wageLevels.standard;
  const w = E.wagePerShift;
  return round((totalStockers(plan) * w.stocker + plan.cashiers * w.cashier + plan.security * w.security) * lvl.mult);
}

export function promoCost(game, plan) {
  return game.departments.reduce((s, dept) => s + promoOf(plan, dept).cost, 0);
}

export function orderCost(game, plan) {
  return round(game.departments.reduce((s, dept) => s + (plan.orders[dept] || 0) * CONFIG.departments[dept].unitCost, 0));
}

export function shelfUnits(game, dept) {
  return (game.shelfStock[dept] || []).reduce((s, v) => s + v, 0);
}

/** Morning: pay for orders and move them into the backroom. */
export function receiveOrders(game) {
  const cost = orderCost(game, game.plan);
  game.cash -= cost;
  for (const dept of game.departments) {
    game.inventory[dept] += game.plan.orders[dept] || 0;
  }
  return cost;
}

/** Night: settle the books, update morale/reputation, write back stock. */
export function closeDay(game, sim) {
  const plan = game.plan;
  const s = sim.stats;
  const um = getUpgradeMods(game);
  const E = CONFIG.economy;

  // Write stock back to the persistent game.
  for (const dept of game.departments) {
    game.inventory[dept] = sim.backroom[dept];
    game.shelfStock[dept] = sim.layout.zoneByDept[dept].shelves.map((sh) => sh.stock);
  }

  // Overnight spoilage.
  let spoilUnits = 0, spoilCost = 0;
  for (const dept of game.departments) {
    const d = CONFIG.departments[dept];
    if (!d.spoilage) continue;
    const back = Math.floor(game.inventory[dept] * d.spoilage);
    game.inventory[dept] -= back;
    let shelfLost = 0;
    game.shelfStock[dept] = game.shelfStock[dept].map((u) => {
      const lost = Math.floor(u * d.spoilage);
      shelfLost += lost;
      return u - lost;
    });
    spoilUnits += back + shelfLost;
    spoilCost += (back + shelfLost) * d.unitCost;
  }

  const wages = wageCost(plan);
  const promos = promoCost(game, plan);
  const overhead = E.overheadPerDay;
  const shrinkTheft = round(s.theftCost);
  const shrinkSpoil = round(spoilCost);
  const shrinkEvents = round(s.eventShrink);
  const shrink = shrinkTheft + shrinkSpoil + shrinkEvents;
  const revenue = round(s.revenue);
  const cogs = round(s.cogs);
  const eventCash = round(s.eventCash);
  const profit = revenue - cogs - wages - promos - overhead + eventCash - shrink;

  const cashBefore = game.cash;
  game.cash = round(game.cash + revenue - wages - promos - overhead + eventCash - s.stockPurchases);

  // Satisfaction & reputation
  const satisfaction = s.moodCount ? round(s.moodSum / s.moodCount) : round(game.reputation);
  const repBefore = game.reputation;
  game.reputation = clamp(round(repBefore + (satisfaction - repBefore) * CONFIG.reputation.blend + s.repDelta), 0, 100);

  // Morale
  const M = CONFIG.morale;
  const staff = totalStockers(plan) + plan.cashiers + plan.security;
  const perStaff = s.spawned / Math.max(1, staff);
  const lvl = E.wageLevels[plan.wage] || E.wageLevels.standard;
  const target = Math.min(100, lvl.moraleTarget + um.moraleTarget);
  const moraleBefore = game.morale;
  const overwork = Math.max(0, perStaff - M.comfortablePerStaff) * M.overworkPerShopper;
  game.morale = clamp(round(moraleBefore + (target - moraleBefore) * M.drift - overwork + s.moraleDelta + um.moraleDaily), 0, 100);

  const byDept = {};
  for (const dept of game.departments) {
    byDept[dept] = {
      units: s.unitsByDept[dept] || 0,
      revenue: round(s.revenueByDept[dept] || 0),
      stockouts: s.stockoutsByDept[dept] || 0,
      backroom: game.inventory[dept],
      shelves: shelfUnits(game, dept),
    };
  }

  const tips = [];
  if (s.abandoned >= 6) tips.push(`${s.abandoned} shoppers gave up in line. Staff more registers or buy fast conveyors.`);
  if (s.stockouts >= 10) tips.push(`Shoppers hit ${s.stockouts} empty shelves. Order more or add stockers.`);
  if (s.thefts >= 3) tips.push(`${s.thefts} items walked out the door. Security or cameras would help.`);
  if (game.morale < 45) tips.push('Morale is low, so staff work slower. Try better wages or a lighter workload.');
  if (overwork > 3) tips.push(`Each staffer handled ~${round(perStaff)} shoppers. That is a lot, and it hurt morale.`);
  if (!tips.length) tips.push('A smooth day. Consider an upgrade or a promotion to grow.');

  const report = {
    day: game.day,
    revenue, cogs, wages, promos, overhead, eventCash, shrinkTheft, shrinkSpoil, shrinkEvents, shrink, profit,
    cashBefore, cashAfter: game.cash, orderSpend: s.orderSpend, stockPurchases: round(s.stockPurchases),
    satisfaction, reputation: game.reputation, repDelta: game.reputation - repBefore,
    morale: game.morale, moraleDelta: game.morale - moraleBefore,
    shoppers: s.spawned, served: s.served, abandoned: s.abandoned, stockouts: s.stockouts,
    lostSales: round(s.lostSales), thefts: s.thefts, caught: s.caught, spoilUnits,
    byDept, events: sim.eventLog.slice(), tips,
  };
  game.history.push({ day: game.day, profit, revenue, satisfaction, morale: game.morale, shrink });
  game.lastReport = report;
  return report;
}
