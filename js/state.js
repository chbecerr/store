// Creates the persistent game state (everything that survives between days).
import { CONFIG } from './config.js';

export function newGame(seed = (Math.random() * 2 ** 31) >>> 0) {
  const departments = CONFIG.activeDepartments.slice();
  const inventory = {}, shelfStock = {};
  const plan = {
    stockers: {}, cashiers: CONFIG.defaultPlan.cashiers, security: CONFIG.defaultPlan.security,
    wage: CONFIG.defaultPlan.wage, orders: {}, prices: {}, promos: {},
  };
  for (const dept of departments) {
    const d = CONFIG.departments[dept];
    inventory[dept] = d.startBackroom;
    shelfStock[dept] = Array(d.shelves).fill(d.shelfCapacity);
    plan.stockers[dept] = CONFIG.defaultPlan.stockers[dept] ?? 1;
    plan.orders[dept] = 0;
    plan.prices[dept] = 1;
    plan.promos[dept] = 'none';
  }
  return {
    version: CONFIG.saveVersion,
    seed,
    day: 1,
    cash: CONFIG.start.cash,
    morale: CONFIG.start.morale,
    reputation: CONFIG.start.reputation,
    departments, inventory, shelfStock, plan,
    upgrades: {},
    history: [],
    lastReport: null,
  };
}
