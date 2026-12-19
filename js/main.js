// Wires the phases together and runs the fixed-step loop.
import { CONFIG } from './config.js';
import { newGame } from './state.js';
import { createDaySim } from './sim.js';
import { Renderer } from './render.js';
import { receiveOrders, closeDay } from './economy.js';
import {
  renderTitle, renderMorning, renderNight, renderChips, showScreen, updateHud, clearTicker,
  showEventModal, modalOpen,
} from './ui.js';

let game = null;
let sim = null;
let speed = 1;
let acc = 0;
let lastTs = 0;
let running = false;
const renderer = new Renderer(document.getElementById('store-canvas'));

function startMorning() {
  renderMorning(game, { onOpen: openDoors });
}

function openDoors() {
  const spend = receiveOrders(game);
  sim = createDaySim(game, { orderSpend: spend });
  speed = 1;
  acc = 0;
  showScreen('day');
  renderChips(game);
  clearTicker();
  renderer.attach(sim);
  if (!running) {
    running = true;
    lastTs = performance.now();
    requestAnimationFrame(frame);
  }
}

function frame(ts) {
  if (!sim) { running = false; return; }
  const dt = Math.min(0.1, (ts - lastTs) / 1000);
  lastTs = ts;

  if (sim.pendingEvent && !modalOpen()) {
    showEventModal(sim.pendingEvent, (i) => sim.resolveEvent(i));
  }

  if (!sim.pendingEvent && !modalOpen() && speed > 0) {
    acc += dt * speed;
    const step = CONFIG.day.step;
    let n = 0;
    while (acc >= step && n < CONFIG.day.maxStepsPerFrame * speed) {
      sim.step(step);
      acc -= step;
      n++;
      if (sim.pendingEvent || sim.done) { acc = 0; break; }
    }
  }

  renderer.draw();
  updateHud(sim, game, speed);

  if (sim.done) {
    const finished = sim;
    sim = null;
    running = false;
    setTimeout(() => endDay(finished), 600);
    return;
  }
  requestAnimationFrame(frame);
}

function endDay(finished) {
  const report = closeDay(game, finished);
  renderNight(game, report, { onBuy: buyUpgrade, onNext: nextMorning });
}

function buyUpgrade(id) {
  const up = CONFIG.upgrades.find((u) => u.id === id);
  const lvl = game.upgrades[id] || 0;
  if (!up || lvl >= up.maxLevel || game.cash < up.cost) return false;
  game.cash -= up.cost;
  game.upgrades[id] = lvl + 1;
  return true;
}

function nextMorning() {
  game.day += 1;
  for (const dept of game.departments) game.plan.orders[dept] = 0;
  startMorning();
}

// Speed controls
document.querySelectorAll('.speed button').forEach((b) => b.addEventListener('click', () => {
  speed = Number(b.dataset.speed);
}));
document.addEventListener('keydown', (e) => {
  if (!sim || modalOpen()) return;
  if (e.code === 'Space') { e.preventDefault(); speed = speed === 0 ? 1 : 0; }
  if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) speed = Number(e.code.slice(-1));
});
// Auto-pause when the tab is hidden.
document.addEventListener('visibilitychange', () => { if (document.hidden && sim) speed = 0; });
window.addEventListener('resize', () => { if (sim) renderer.resize(); });

renderTitle({
  onNew: () => {
    game = newGame();
    startMorning();
  },
});
