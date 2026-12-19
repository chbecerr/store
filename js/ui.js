// DOM screens: title, morning planner, day HUD, event modal, night report.
import { CONFIG } from './config.js';
import {
  estimateDemand, wageCost, promoCost, orderCost, shelfUnits, laneCounts, totalStockers, deptWeights,
  expectedShoppers,
} from './economy.js';

const $ = (sel) => document.querySelector(sel);
const money = (n) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString()}`;
const price = (n) => (Math.abs(n) < 100 && Math.round(n) !== n ? `$${n.toFixed(2)}` : money(n));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');

export function showScreen(id) {
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== `screen-${id}`;
  window.scrollTo(0, 0);
}

export function renderChips(game) {
  $('#chips').innerHTML = `
    <span class="chip ${game.cash < 0 ? 'neg' : ''}" title="Cash">💰 ${money(game.cash)}</span>
    <span class="chip" title="Staff morale">💪 ${game.morale}</span>
    <span class="chip" title="Reputation">⭐ ${game.reputation}</span>`;
}

// ── Title ────────────────────────────────────────────────
export function renderTitle({ onNew }) {
  const el = $('#screen-title');
  el.innerHTML = `
    <div class="hero">
      <img src="assets/logo.svg" alt="Oakbin logo">
      <h1>${esc(CONFIG.store.fullName)}</h1>
      <p class="tag">${esc(CONFIG.store.tagline)}</p>
      <div class="actions">
        <button class="btn" id="btn-new">Start a new store</button>
      </div>
    </div>
    <div class="card howto">
      <h3>How a day works</h3>
      <ol>
        <li><b>Morning:</b> schedule staff, order stock, set prices and pick promotions.</li>
        <li><b>Day:</b> watch ${CONFIG.day.seconds} seconds of shoppers. Pause or speed up, and make the call when something goes wrong.</li>
        <li><b>Night:</b> read the report on profit, satisfaction, morale and shrink, then invest in upgrades.</li>
      </ol>
    </div>`;
  el.querySelector('#btn-new').onclick = onNew;
  showScreen('title');
}

// ── Morning ──────────────────────────────────────────────
function stepperHTML(key, value, min, max) {
  return `<span class="stepper" data-key="${key}">
      <button type="button" data-d="-1" aria-label="Decrease" ${value <= min ? 'disabled' : ''}>−</button>
      <output>${value}</output>
      <button type="button" data-d="1" aria-label="Increase" ${value >= max ? 'disabled' : ''}>+</button>
    </span>`;
}

export function renderMorning(game, { onOpen }) {
  const el = $('#screen-morning');
  const plan = game.plan;
  const lanes = laneCounts(game);
  plan.cashiers = Math.min(plan.cashiers, lanes.staffed);

  const rerender = () => renderMorning(game, { onOpen });
  const demand = estimateDemand(game, plan);
  const baseW = deptWeights(game, { ...plan, prices: {}, promos: {} });
  const curW = deptWeights(game, plan);
  const shoppers = Math.round(expectedShoppers(game, plan));
  const wages = wageCost(plan);
  const promos = promoCost(game, plan);
  const orders = orderCost(game, plan);
  const short = orders > game.cash;
  const E = CONFIG.economy;

  const deptCards = game.departments.map((dept) => {
    const d = CONFIG.departments[dept];
    const onShelf = shelfUnits(game, dept);
    const cap = d.shelves * d.shelfCapacity;
    const back = game.inventory[dept];
    const p = plan.prices[dept];
    const demandChange = Math.round((curW[dept] / baseW[dept] - 1) * 100);
    const promoBtns = Object.entries(CONFIG.promotions).map(([id, p]) =>
      `<button type="button" data-promo="${dept}:${id}" aria-pressed="${plan.promos[dept] === id}">${esc(p.label)}${p.cost ? ` · ${money(p.cost)}` : ''}</button>`).join('');
    const suggested = Math.max(0, Math.ceil((demand[dept] * 1.15 - back - onShelf * 0.5) / d.orderStep) * d.orderStep);
    return `
    <div class="card" style="--dept:${d.color}">
      <h3 class="dept-head">${d.icon} ${esc(d.name)} <span class="sub">~${demand[dept]} units expected</span></h3>
      <div class="stockbar">
        <span>Shelves <b>${onShelf}/${cap}</b></span>
        <span>Backroom <b>${back}</b></span>
        <span>Cost <b>${price(d.unitCost)}</b> · Base price <b>${price(d.basePrice)}</b></span>
      </div>
      <div class="row">
        <div class="label">Order stock <small>${money((plan.orders[dept] || 0) * d.unitCost)} · arrives before opening</small></div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
          <button type="button" class="btn secondary small" data-suggest="${dept}:${suggested}">Suggest ${suggested}</button>
          ${stepperHTML(`order:${dept}`, plan.orders[dept] || 0, 0, 9999)}
        </div>
      </div>
      <div class="row" style="display:block">
        <div class="price-row">
          <label for="price-${dept}">Price</label>
          <span class="val">${p.toFixed(2)}× · ${price(d.basePrice * p)}</span>
          <input id="price-${dept}" type="range" min="${CONFIG.priceRange.min}" max="${CONFIG.priceRange.max}" step="${CONFIG.priceRange.step}" value="${p}" data-price="${dept}" style="grid-column:1/-1">
          <span class="hint ${demandChange > 0 ? 'good' : demandChange < 0 ? 'bad' : ''}" style="grid-column:1/-1">
            Demand ${demandChange >= 0 ? '+' : ''}${demandChange}% vs. normal · margin ${price(d.basePrice * p * CONFIG.promotions[plan.promos[dept]].priceMult - d.unitCost)}/unit
          </span>
        </div>
      </div>
      <div class="row" style="display:block">
        <div class="label" style="margin-bottom:6px">Promotion</div>
        <div class="seg">${promoBtns}</div>
      </div>
    </div>`;
  }).join('');

  const stockerRows = game.departments.map((dept) => {
    const d = CONFIG.departments[dept];
    return `<div class="row"><div class="label">${d.icon} ${esc(d.name)} stockers <small>${money(E.wagePerShift.stocker)} each</small></div>
      ${stepperHTML(`stockers:${dept}`, plan.stockers[dept], 0, CONFIG.staffLimits.stockersPerDept)}</div>`;
  }).join('');

  const wageBtns = Object.entries(E.wageLevels).map(([id, w]) =>
    `<button type="button" data-wage="${id}" aria-pressed="${plan.wage === id}">${esc(w.label)} ×${w.mult}</button>`).join('');

  el.innerHTML = `
    <h2>☀️ Morning · Day ${game.day}</h2>
    <p class="lede">About <b>${shoppers}</b> shoppers expected today. Plan, then open the doors.</p>
    <div class="grid two">
      <div class="card">
        <h3>👥 Staffing <span class="sub">${totalStockers(plan) + plan.cashiers + plan.security} on shift</span></h3>
        ${stockerRows}
        <div class="row"><div class="label">🧾 Cashiers <small>${lanes.staffed} lanes${lanes.self ? ` + ${lanes.self} self-checkout` : ''} · ${money(E.wagePerShift.cashier)} each</small></div>
          ${stepperHTML('cashiers', plan.cashiers, 0, lanes.staffed)}</div>
        <div class="row"><div class="label">🛡️ Security <small>Catches shoplifters · ${money(E.wagePerShift.security)} each</small></div>
          ${stepperHTML('security', plan.security, 0, CONFIG.staffLimits.security)}</div>
        <div class="row" style="display:block">
          <div class="label" style="margin-bottom:6px">Wage level <small>Higher pay pulls morale up; morale sets how fast staff work.</small></div>
          <div class="seg">${wageBtns}</div>
        </div>
      </div>
      <div>${deptCards}</div>
    </div>
    <div class="footer-bar">
      <div class="footer-inner">
        <div class="footer-sum">
          Orders now <b>${money(orders)}</b> · Tonight: wages <b>${money(wages)}</b>, promos <b>${money(promos)}</b>, overhead <b>${money(E.overheadPerDay)}</b><br>
          ${short ? `<span class="warn">Not enough cash for these orders (${money(game.cash)}).</span>` : `Cash after orders: <b>${money(game.cash - orders)}</b>`}
        </div>
        <button class="btn amber" id="btn-open" ${short ? 'disabled' : ''}>Open doors ▶</button>
      </div>
    </div>`;

  // Wiring
  el.querySelectorAll('.stepper').forEach((st) => {
    st.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const dir = Number(b.dataset.d);
      const [kind, dept] = st.dataset.key.split(':');
      if (kind === 'order') plan.orders[dept] = Math.max(0, (plan.orders[dept] || 0) + dir * CONFIG.departments[dept].orderStep);
      else if (kind === 'stockers') plan.stockers[dept] = Math.max(0, Math.min(CONFIG.staffLimits.stockersPerDept, plan.stockers[dept] + dir));
      else if (kind === 'cashiers') plan.cashiers = Math.max(0, Math.min(lanes.staffed, plan.cashiers + dir));
      else if (kind === 'security') plan.security = Math.max(0, Math.min(CONFIG.staffLimits.security, plan.security + dir));
      keepScroll(rerender);
    });
  });
  el.querySelectorAll('[data-suggest]').forEach((b) => b.addEventListener('click', () => {
    const [dept, n] = b.dataset.suggest.split(':');
    plan.orders[dept] = Number(n);
    keepScroll(rerender);
  }));
  el.querySelectorAll('[data-price]').forEach((inp) => inp.addEventListener('change', () => {
    plan.prices[inp.dataset.price] = Math.round(Number(inp.value) * 100) / 100;
    keepScroll(rerender);
  }));
  el.querySelectorAll('[data-price]').forEach((inp) => inp.addEventListener('input', () => {
    const v = Number(inp.value);
    const d = CONFIG.departments[inp.dataset.price];
    inp.parentElement.querySelector('.val').textContent = `${v.toFixed(2)}× · ${price(d.basePrice * v)}`;
  }));
  el.querySelectorAll('[data-promo]').forEach((b) => b.addEventListener('click', () => {
    const [dept, id] = b.dataset.promo.split(':');
    plan.promos[dept] = id;
    keepScroll(rerender);
  }));
  el.querySelectorAll('[data-wage]').forEach((b) => b.addEventListener('click', () => {
    plan.wage = b.dataset.wage;
    keepScroll(rerender);
  }));
  el.querySelector('#btn-open').onclick = onOpen;
  renderChips(game);
  showScreen('morning');
}

function keepScroll(fn) {
  const y = window.scrollY;
  fn();
  window.scrollTo(0, y);
}

// ── Day HUD ──────────────────────────────────────────────
export function updateHud(sim, game, speed) {
  $('#hud-day').textContent = `Day ${game.day}`;
  $('#hud-clock').textContent = sim.clock();
  $('#hud-progress').style.width = `${Math.min(100, (sim.t / sim.duration) * 100)}%`;
  $('#hud-rev').textContent = money(sim.stats.revenue);
  $('#hud-shoppers').textContent = sim.shoppers.length;
  const sat = sim.liveSatisfaction();
  $('#hud-sat').textContent = sat == null ? '–' : sat;
  $('#hud-served').textContent = sim.stats.served;
  $('#hud-lost').textContent = sim.stats.abandoned;
  $('#paused-badge').hidden = speed !== 0 || !!sim.pendingEvent;
  document.querySelectorAll('.speed button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speed)));
  const last = sim.log[sim.log.length - 1];
  const tk = $('#ticker');
  if (last && tk.dataset.t !== String(last.t)) {
    tk.dataset.t = String(last.t);
    tk.innerHTML = `<span class="${last.kind}">${esc(last.text)}</span>`;
  }
}

export function clearTicker() {
  const tk = $('#ticker');
  tk.textContent = 'Doors open! Shoppers are on their way.';
  tk.dataset.t = '';
}

// ── Event modal ─────────────────────────────────────────
export function showEventModal(ev, onChoose) {
  const modal = $('#modal');
  $('#modal-icon').textContent = ev.icon || '❗';
  $('#modal-title').textContent = ev.title;
  $('#modal-text').textContent = ev.text;
  const box = $('#modal-choices');
  box.innerHTML = ev.choices.map((c, i) => `
    <button type="button" class="choice" data-i="${i}" ${c.disabled ? 'disabled' : ''}>
      <strong>${esc(c.label)}</strong>
      <small>${esc(c.disabled || c.hint || '')}</small>
    </button>`).join('');
  box.querySelectorAll('.choice').forEach((b) => b.addEventListener('click', () => {
    const result = onChoose(Number(b.dataset.i));
    if (result == null) return;
    $('#modal-text').textContent = result;
    box.innerHTML = '<button type="button" class="btn" id="modal-ok">Back to the floor</button>';
    box.querySelector('#modal-ok').onclick = () => { modal.hidden = true; };
    box.querySelector('#modal-ok').focus();
  }));
  modal.hidden = false;
  box.querySelector('.choice:not(:disabled)')?.focus();
}

export function modalOpen() { return !$('#modal').hidden; }

// ── Night ────────────────────────────────────────────────
export function renderNight(game, r, { onBuy, onNext }) {
  const el = $('#screen-night');
  const rerender = () => renderNight(game, r, { onBuy, onNext });
  const delta = (n) => `<span class="delta ${n > 0 ? 'pos' : n < 0 ? 'neg' : ''}">${signed(n)}</span>`;
  const meter = (v) => `<div class="meter"><div style="width:${v}%;background:${v >= 60 ? 'var(--good)' : v >= 40 ? 'var(--amber)' : 'var(--bad)'}"></div></div>`;
  const shrinkPct = r.revenue ? Math.round((r.shrink / r.revenue) * 1000) / 10 : 0;

  const deptRows = game.departments.map((dept) => {
    const d = CONFIG.departments[dept];
    const b = r.byDept[dept];
    return `<tr><td>${d.icon} ${esc(d.name)}<br><small class="hint">${b.units} sold · ${b.stockouts} empty-shelf misses · ${b.shelves} on shelves, ${b.backroom} in back</small></td><td>${money(b.revenue)}</td></tr>`;
  }).join('');

  const events = r.events.length
    ? `<ul class="list">${r.events.map((e) => `<li>${e.icon} <b>${esc(e.title)}:</b> ${esc(e.choice)}. <span class="hint">${esc(e.result)}</span></li>`).join('')}</ul>`
    : '<p class="hint">A quiet day.</p>';

  const ups = CONFIG.upgrades.map((u) => {
    const lvl = game.upgrades[u.id] || 0;
    const maxed = lvl >= u.maxLevel;
    const afford = game.cash >= u.cost;
    return `<div class="upgrade ${lvl ? 'owned' : ''}">
      <div class="ic">${u.icon}</div>
      <div><div class="nm">${esc(u.name)}${u.maxLevel > 1 ? ` <small class="hint">(${lvl}/${u.maxLevel})</small>` : ''}</div><div class="ds">${esc(u.desc)}</div></div>
      <div>${maxed ? '<span class="hint good">Owned ✓</span>'
        : `<button type="button" class="btn small ${afford ? '' : 'secondary'}" data-buy="${u.id}" ${afford ? '' : 'disabled'}>${money(u.cost)}</button>`}</div>
    </div>`;
  }).join('');

  el.innerHTML = `
    <h2>🌙 Night · Day ${r.day} report</h2>
    <p class="lede">${r.shoppers} shoppers came in, ${r.served} checked out.</p>
    <div class="card">
      <div class="hint">Net profit</div>
      <div class="big-number ${r.profit >= 0 ? 'pos' : 'neg'}">${money(r.profit)}</div>
      <div class="hint">Cash: ${money(r.cashBefore + r.orderSpend)} at dawn → ${money(r.cashAfter)} now (spent ${money(r.orderSpend)} on orders${r.stockPurchases ? `, ${money(r.stockPurchases)} on deals` : ''})</div>
    </div>
    <div class="tiles" style="margin-bottom:12px">
      <div class="tile"><div class="k">Satisfaction</div><div class="v">${r.satisfaction}</div>${meter(r.satisfaction)}<div class="hint">Reputation ${r.reputation} ${delta(r.repDelta)}</div></div>
      <div class="tile"><div class="k">Morale</div><div class="v">${r.morale}${delta(r.moraleDelta)}</div>${meter(r.morale)}<div class="hint">Staff speed follows morale</div></div>
      <div class="tile"><div class="k">Shrink</div><div class="v">${money(r.shrink)}</div><div class="hint">${shrinkPct}% of sales · ${r.thefts} stolen, ${r.caught} caught</div></div>
      <div class="tile"><div class="k">Lost sales</div><div class="v">${money(r.lostSales)}</div><div class="hint">${r.abandoned} gave up · ${r.stockouts} empty shelves</div></div>
    </div>
    <div class="grid two">
      <div class="card">
        <h3>📒 Profit &amp; loss</h3>
        <table class="pl">
          <tr><td>Sales</td><td>${money(r.revenue)}</td></tr>
          ${deptRows.replace(/<tr>/g, '<tr class="sub">')}
          <tr><td>Cost of goods sold</td><td class="neg-text">${money(-r.cogs)}</td></tr>
          <tr><td>Wages</td><td class="neg-text">${money(-r.wages)}</td></tr>
          <tr><td>Promotions</td><td class="neg-text">${money(-r.promos)}</td></tr>
          <tr><td>Overhead</td><td class="neg-text">${money(-r.overhead)}</td></tr>
          <tr><td>Events</td><td class="${r.eventCash < 0 ? 'neg-text' : ''}">${money(r.eventCash)}</td></tr>
          <tr><td>Shrink</td><td class="neg-text">${money(-r.shrink)}</td></tr>
          <tr class="sub"><td>Theft ${money(r.shrinkTheft)} · Spoilage ${money(r.shrinkSpoil)} (${r.spoilUnits} units) · Incidents ${money(r.shrinkEvents)}</td><td></td></tr>
          <tr class="total"><td>Net profit</td><td class="${r.profit >= 0 ? 'pos-text' : 'neg-text'}">${money(r.profit)}</td></tr>
        </table>
      </div>
      <div>
        <div class="card"><h3>💡 Manager notes</h3><ul class="list">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
        <div class="card"><h3>📣 Today’s events</h3>${events}</div>
      </div>
    </div>
    <div class="card">
      <h3>🔧 Upgrades <span class="sub">Cash ${money(game.cash)}</span></h3>
      <div class="upgrades">${ups}</div>
    </div>
    <div class="footer-bar">
      <div class="footer-inner">
        <div class="footer-sum">Day ${r.day} closed. Cash on hand: <b>${money(game.cash)}</b></div>
        <button class="btn amber" id="btn-next">Next morning ▶</button>
      </div>
    </div>`;

  el.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => {
    if (onBuy(b.dataset.buy)) keepScroll(rerender);
  }));
  el.querySelector('#btn-next').onclick = onNext;
  renderChips(game);
  showScreen('night');
}
