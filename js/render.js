// Canvas renderer. Reads simulation state; never changes it.
import { CONFIG } from './config.js';

const MOOD_COLORS = ['#d64545', '#e0a82e', '#3aa66a'];
const SHIRTS = ['#e07a5f', '#81b29a', '#f2cc8f', '#9a8c98', '#5fa8d3', '#c08497'];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sim = null;
    this.fx = [];
    this.scale = 4;
    this.ox = 0;
    this.oy = 0;
  }

  attach(sim) {
    this.sim = sim;
    this.fx = [];
    this.resize();
  }

  resize() {
    const c = this.canvas;
    const wrap = c.parentElement;
    const W = CONFIG.layout.width, H = CONFIG.layout.height;
    const availW = wrap.clientWidth;
    const availH = Math.max(200, wrap.clientHeight || availW * H / W);
    const scale = Math.min(availW / W, availH / H);
    const cssW = Math.floor(W * scale), cssH = Math.floor(H * scale);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    c.width = Math.floor(cssW * dpr);
    c.height = Math.floor(cssH * dpr);
    this.dpr = dpr;
    this.scale = scale;
  }

  draw() {
    const sim = this.sim;
    if (!sim) return;
    const ctx = this.ctx;
    const s = this.scale * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    this.u = 1 / s; // one device pixel in world units

    this.drawFloor(sim);
    this.drawZones(sim);
    this.drawCheckouts(sim);
    this.drawPeople(sim);
    this.drawFx(sim);
  }

  // Font size in world units with a readable minimum in CSS px.
  font(worldSize, minPx = 9, weight = 600) {
    const px = Math.max(minPx, worldSize * this.scale);
    return `${weight} ${px / this.scale}px system-ui, -apple-system, Segoe UI, sans-serif`;
  }

  drawFloor(sim) {
    const ctx = this.ctx;
    const { width: W, height: H, corridorY } = sim.layout;
    ctx.fillStyle = '#f4efe4';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120,100,70,0.07)';
    ctx.lineWidth = 0.15;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 4) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y <= H; y += 4) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    // main corridor
    ctx.fillStyle = 'rgba(214,196,160,0.35)';
    ctx.fillRect(0, corridorY - 2.5, W, 5);
    // checkout floor
    ctx.fillStyle = 'rgba(47,107,63,0.06)';
    ctx.fillRect(0, CONFIG.layout.checkoutY - 3.5, W, H - CONFIG.layout.checkoutY + 3.5);
    // walls
    ctx.strokeStyle = '#6b5b45';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(0.4, 0.4, W - 0.8, H - 0.8);
    // entrance & exit gaps
    const ex = sim.layout.exit.x, en = sim.layout.entrance.x;
    ctx.fillStyle = '#f4efe4';
    ctx.fillRect(ex - 3.5, H - 1.4, (en + 4) - (ex - 3.5), 1.6);
    ctx.fillStyle = '#2f6b3f';
    ctx.font = this.font(1.8, 8, 700);
    ctx.textAlign = 'center';
    ctx.fillText('IN ▲', en, H - 2.4);
    ctx.fillText('▼ OUT', ex, H - 2.4);
    ctx.textAlign = 'left';
  }

  drawZones(sim) {
    const ctx = this.ctx;
    for (const z of sim.layout.zones) {
      const d = CONFIG.departments[z.dept];
      ctx.fillStyle = hexA(d.color, 0.09);
      roundRect(ctx, z.x + 0.6, z.y + 0.6, z.w - 1.2, z.h - 1.2, 1.5);
      ctx.fill();
      ctx.strokeStyle = hexA(d.color, 0.35);
      ctx.lineWidth = 0.25;
      ctx.stroke();
      // label
      ctx.fillStyle = shade(d.color, -0.25);
      ctx.font = this.font(2.2, 10, 800);
      ctx.textAlign = 'right';
      ctx.fillText(`${d.icon} ${d.name.toUpperCase()}`, z.x + z.w - 2, z.y + 3.2);
      ctx.textAlign = 'left';
      // backroom cage
      const back = sim.backroom[z.dept];
      ctx.fillStyle = back > 0 ? '#c9b48a' : '#d9a0a0';
      roundRect(ctx, z.cage.x - 1.6, z.cage.y - 1.5, 6.5, 3, 0.5);
      ctx.fill();
      ctx.fillStyle = '#4a3c28';
      ctx.font = this.font(1.5, 8, 700);
      ctx.fillText(`📦${back}`, z.cage.x - 1.2, z.cage.y + 0.6);

      for (const sh of z.shelves) this.drawShelf(sh, d, sim.t);
    }
  }

  drawShelf(sh, d, t) {
    const ctx = this.ctx;
    const frac = sh.stock / sh.cap;
    ctx.fillStyle = '#8a7556';
    roundRect(ctx, sh.x, sh.y, sh.w, sh.h, 0.4);
    ctx.fill();
    // stock fill
    const pad = 0.35;
    const innerW = sh.w - pad * 2;
    ctx.fillStyle = frac > 0.25 ? d.color : '#d97a3a';
    if (frac > 0) {
      ctx.fillRect(sh.x + pad, sh.y + pad, innerW * frac, sh.h - pad * 2);
      // product ticks
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      const step = Math.max(1, innerW / sh.cap);
      for (let x = sh.x + pad + step; x < sh.x + pad + innerW * frac; x += step * Math.max(1, Math.round(1.2 / step))) {
        ctx.fillRect(x, sh.y + pad, 0.12, sh.h - pad * 2);
      }
    }
    if (frac === 0) {
      const blink = Math.sin(t * 8) > 0;
      ctx.strokeStyle = blink ? '#d64545' : 'rgba(214,69,69,0.4)';
      ctx.lineWidth = 0.35;
      roundRect(ctx, sh.x - 0.2, sh.y - 0.2, sh.w + 0.4, sh.h + 0.4, 0.5);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = this.font(1.4, 8, 800);
      ctx.textAlign = 'center';
      ctx.fillText('EMPTY', sh.x + sh.w / 2, sh.y + sh.h * 0.8);
      ctx.textAlign = 'left';
    }
  }

  drawCheckouts(sim) {
    const ctx = this.ctx;
    for (const ln of sim.lanes) {
      const open = (ln.kind === 'self' || ln.staffedBy) && !ln.eventClosed;
      const self = ln.kind === 'self';
      // counter
      ctx.fillStyle = open ? (self ? '#5a7fa8' : '#2f6b3f') : '#9b9488';
      roundRect(ctx, ln.x + 0.9, ln.y - 3, 1.8, 4.5, 0.4);
      ctx.fill();
      // belt
      ctx.fillStyle = '#3b3b3b';
      ctx.fillRect(ln.x + 1.2, ln.y - 2.7, 1.2, 2.4);
      // lane light
      ctx.fillStyle = open ? '#7be08f' : '#d64545';
      ctx.beginPath();
      ctx.arc(ln.x + 1.8, ln.y - 4, 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4a3c28';
      ctx.font = this.font(1.4, 8, 700);
      ctx.textAlign = 'center';
      ctx.fillText(self ? 'SELF' : `${ln.id + 1}`, ln.x + 1.8, ln.y + 3.4);
      ctx.textAlign = 'left';
      // cashier
      if (ln.staffedBy && !self) {
        drawPerson(ctx, ln.x + 3.8, ln.y - 0.8, 1.05, '#7a4fb0', ln.eventClosed ? '#9b9488' : null);
      }
      // service progress
      if (ln.serving && ln.need) {
        const p = Math.min(1, ln.progress / ln.need);
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(ln.x - 1.8, ln.y + 1.2, 3.6, 0.6);
        ctx.fillStyle = '#f2a541';
        ctx.fillRect(ln.x - 1.8, ln.y + 1.2, 3.6 * p, 0.6);
      }
    }
  }

  drawPeople(sim) {
    const ctx = this.ctx;
    for (const k of sim.stockers) {
      drawPerson(ctx, k.x, k.y, 1.1, '#2f6b3f', null);
      if (k.carry > 0) {
        ctx.fillStyle = '#c9a26b';
        ctx.fillRect(k.x + 0.5, k.y - 1.6, 1.4, 1.1);
        ctx.strokeStyle = '#7a5c33';
        ctx.lineWidth = 0.12;
        ctx.strokeRect(k.x + 0.5, k.y - 1.6, 1.4, 1.1);
      }
      if (k.paused) {
        ctx.font = this.font(1.6, 9);
        ctx.fillText('🧽', k.x - 0.8, k.y - 1.4);
      }
    }
    for (const s of sim.shoppers) {
      const mood = s.mood;
      const ring = mood >= 62 ? MOOD_COLORS[2] : mood >= 40 ? MOOD_COLORS[1] : MOOD_COLORS[0];
      drawPerson(ctx, s.x, s.y, 0.95, SHIRTS[s.hue], ring);
      if (s.units > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 0.12;
        ctx.fillRect(s.x + 0.9, s.y - 0.1, 1.2, 0.9);
        ctx.strokeRect(s.x + 0.9, s.y - 0.1, 1.2, 0.9);
      }
    }
    for (const g of sim.guards) {
      drawPerson(ctx, g.x, g.y, 1.15, '#22324f', g.state === 'chase' ? '#f2a541' : null);
      ctx.fillStyle = '#f2cc4f';
      ctx.beginPath();
      ctx.arc(g.x + 0.35, g.y - 0.1, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawFx(sim) {
    const ctx = this.ctx;
    while (sim.fx.length) this.fx.push(sim.fx.shift());
    const life = 1.8;
    this.fx = this.fx.filter((f) => sim.t - f.t < life && sim.t >= f.t);
    ctx.textAlign = 'center';
    for (const f of this.fx) {
      const age = (sim.t - f.t) / life;
      ctx.globalAlpha = 1 - age * age;
      const y = f.y - age * 4;
      ctx.font = this.font(1.7, 10, 800);
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = f.kind === 'money' ? '#2f7d3a' : f.kind === 'bad' ? '#c23b3b' : f.kind === 'good' ? '#2459a8' : '#333';
      ctx.fillText(f.text, f.x, y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }
}

function drawPerson(ctx, x, y, r, shirt, ring) {
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.beginPath();
  ctx.ellipse(x + 0.2, y + 0.35, r, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (ring) {
    ctx.strokeStyle = ring;
    ctx.lineWidth = 0.35;
    ctx.stroke();
  }
  ctx.fillStyle = '#f1d3b3';
  ctx.beginPath();
  ctx.arc(x, y - 0.1, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.round(Math.max(0, Math.min(255, c + c * amt)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
