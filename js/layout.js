// Builds the store floor plan in world units. Pure data, no drawing.
import { CONFIG } from './config.js';

export function buildLayout(deptIds, staffedLanes, kioskLanes) {
  const L = CONFIG.layout;
  const n = deptIds.length;
  const cols = Math.min(L.maxCols, n);
  const rows = Math.ceil(n / cols);
  const zw = (L.zoneRight - L.zoneLeft) / cols;
  const zh = (L.zoneBottom - L.zoneTop) / rows;

  const zones = deptIds.map((dept, i) => {
    const d = CONFIG.departments[dept];
    const c = i % cols;
    const r = Math.floor(i / cols);
    const x = L.zoneLeft + c * zw;
    const y = L.zoneTop + r * zh;
    const aisleX = x + 2.4;
    const shelves = [];
    const top = y + 5;
    const span = zh - 7;
    const gap = span / d.shelves;
    for (let k = 0; k < d.shelves; k++) {
      const sy = top + k * gap;
      shelves.push({
        dept, idx: k,
        x: x + 5, y: sy, w: zw - 7.5, h: Math.min(2.6, gap * 0.35),
        accessY: sy + Math.min(2.6, gap * 0.35) + Math.min(1.8, gap * 0.3),
      });
    }
    return { dept, x, y, w: zw, h: zh, aisleX, aisles: [aisleX, x + zw - 1.2], cage: { x: aisleX + 1.6, y: y + 2.4 }, shelves };
  });

  const total = staffedLanes + kioskLanes;
  const step = Math.min(L.laneMaxStep, L.laneSpanX / Math.max(1, total));
  const lanes = [];
  for (let i = 0; i < total; i++) {
    lanes.push({
      id: i,
      kind: i < staffedLanes ? 'staffed' : 'self',
      x: L.laneStartX + i * step,
      y: L.checkoutY,
    });
  }

  return {
    width: L.width, height: L.height, corridorY: L.corridorY,
    entrance: { x: L.entranceX, y: L.height + 1 },
    exit: { x: L.exitX, y: L.height + 2 },
    zones, lanes,
    zoneByDept: Object.fromEntries(zones.map((z) => [z.dept, z])),
  };
}
