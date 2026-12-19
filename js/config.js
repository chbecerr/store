// ─────────────────────────────────────────────────────────────
// Oakbin Supercenter: every balance number lives in this file.
// Tweak freely; nothing else in the codebase hard-codes tuning.
// ─────────────────────────────────────────────────────────────

export const CONFIG = {
  saveVersion: 1,

  store: {
    name: 'Oakbin',
    fullName: 'Oakbin Supercenter',
    tagline: 'Big store. Good neighbors.',
  },

  start: {
    cash: 6000,
    morale: 70,        // 0–100
    reputation: 60,    // 0–100, drives foot traffic
  },

  day: {
    seconds: 90,           // real seconds per day at 1x
    openHour: 8,           // clock shown in HUD
    closeHour: 22,
    doorsCloseAt: 0.9,     // fraction of the day after which no new shoppers arrive
    step: 1 / 30,          // fixed simulation step (seconds)
    maxStepsPerFrame: 15,
    speeds: [1, 2, 3],
  },

  economy: {
    overheadPerDay: 320,   // rent, utilities, the works
    wagePerShift: { stocker: 90, cashier: 85, security: 110 },
    wageLevels: {
      lean:     { label: 'Lean',     mult: 0.85, moraleTarget: 45 },
      standard: { label: 'Standard', mult: 1.0,  moraleTarget: 68 },
      generous: { label: 'Generous', mult: 1.2,  moraleTarget: 88 },
    },
  },

  traffic: {
    baseShoppers: 130,     // expected shoppers on an average day
    repEffect: 0.8,        // traffic mult = 1 + (rep - 50) / 100 * repEffect
    itemsPerShopper: [1, 4],
    // Shape of arrivals across the open hours (u = 0..1)
    curve: {
      base: 0.7,
      peaks: [
        { at: 0.33, height: 0.9, width: 0.12 },  // lunch rush
        { at: 0.72, height: 1.1, width: 0.13 },  // after work
      ],
    },
  },

  shopper: {
    speed: [17, 21],          // world units / second
    browse: [0.6, 1.3],        // seconds at a shelf
    patience: [12, 20],        // seconds in line before giving up
    startMood: [62, 78],
    priceMood: 25,             // mood per 1.0 of price multiplier below/above 1.0, per item picked
    stockoutMood: -12,
    queueGrace: 4,             // seconds of waiting before mood drops
    queueMoodPerSec: -1.4,
    abandonMood: -20,
    fastCheckoutMood: 4,
    promoMood: 3,
  },

  staffLimits: { stockersPerDept: 4, security: 3 },

  stocker: {
    speed: 18,
    restockPerUnit: 0.1,       // seconds per unit placed on shelf
    lowThreshold: 0.5,         // restock shelves below this fraction
  },

  checkout: {
    baseLanes: 4,
    maxLanes: 6,
    serviceBase: 1.2,          // seconds per customer
    perItem: 0.28,             // + seconds per unit
    selfCheckoutMult: 1.7,     // kiosks are slower but need no cashier
    queueSpacing: 2.1,
  },

  security: {
    speed: 8,
    chaseSpeed: 17,
    catchChancePerGuard: 0.45, // chance each guard notices a thief
    patrolPause: [1, 3],
  },

  theft: {
    baseChance: 0.045,         // share of shoppers who are shoplifters
    itemsPerThief: [1, 2],
  },

  morale: {
    comfortablePerStaff: 20,   // shoppers per staff member before overwork
    overworkPerShopper: 0.4,   // morale lost per shopper above comfortable
    drift: 0.3,                // how fast morale moves toward wage target
    speedAtZero: 0.7,          // staff speed multiplier at morale 0
    speedAtFull: 1.2,          // ...and at morale 100
  },

  reputation: { blend: 0.35 }, // how much of today's satisfaction sticks

  // ── Departments ────────────────────────────────────────────
  departments: {
    grocery: {
      name: 'Grocery', icon: '🥕', color: '#4f9d55',
      unitCost: 3.0, basePrice: 5.5,
      shelves: 3, shelfCapacity: 40, carry: 15,
      demandWeight: 1.0, buyChance: 0.95, elasticity: 1.6,
      qty: [1, 2], theftRisk: 0.6, spoilage: 0.06,
      startBackroom: 160, orderStep: 20, flashDealUnits: 120,
    },
    electronics: {
      name: 'Electronics', icon: '🎧', color: '#3f7fd0',
      unitCost: 68, basePrice: 110,
      shelves: 3, shelfCapacity: 10, carry: 4,
      demandWeight: 0.14, buyChance: 0.55, elasticity: 2.2,
      qty: [1, 1], theftRisk: 2.2, spoilage: 0,
      startBackroom: 24, orderStep: 5, flashDealUnits: 15,
    },
  },
  activeDepartments: ['grocery', 'electronics'],

  priceRange: { min: 0.8, max: 1.3, step: 0.05 },

  defaultPlan: {
    stockers: { grocery: 2, electronics: 1 },
    cashiers: 3,
    security: 1,
    wage: 'standard',
  },

  // ── Promotions (one per department per day) ─────────────────
  promotions: {
    none:   { label: 'No promo',        cost: 0,   demand: 1.0,  traffic: 0,    priceMult: 1.0, mood: 0 },
    flyer:  { label: 'Flyer ad',        cost: 180, demand: 1.15, traffic: 0.06, priceMult: 1.0, mood: 0 },
    sale:   { label: '10% off sale',    cost: 60,  demand: 1.35, traffic: 0.02, priceMult: 0.9, mood: 3 },
    endcap: { label: 'Endcap display',  cost: 90,  demand: 1.25, traffic: 0,    priceMult: 1.0, mood: 0 },
  },

  // ── Upgrades (bought at night) ──────────────────────────────
  upgrades: [
    { id: 'lane',      name: 'Extra checkout lane', icon: '🛒', cost: 2400, maxLevel: 2,
      desc: 'Adds a staffed lane (you still need a cashier for it).', effects: { extraLanes: 1 } },
    { id: 'kiosks',    name: 'Self-checkout pair',  icon: '🖥️', cost: 3200, maxLevel: 1,
      desc: 'Two kiosks that need no cashier, but run slower.', effects: { selfKiosks: 2 } },
    { id: 'cameras',   name: 'Security cameras',    icon: '📹', cost: 1800, maxLevel: 1,
      desc: 'Fewer shoplifters dare to try (−35%).', effects: { theftMult: 0.65 } },
    { id: 'breakroom', name: 'Break room refresh',  icon: '☕', cost: 1500, maxLevel: 1,
      desc: 'Higher morale target and +3 morale a day.', effects: { moraleTarget: 6, moraleDaily: 3 } },
    { id: 'scanners',  name: 'Handheld scanners',   icon: '📟', cost: 1300, maxLevel: 1,
      desc: 'Stockers restock 30% faster.', effects: { restockMult: 1.3 } },
    { id: 'conveyor',  name: 'Fast conveyors',      icon: '⚙️', cost: 1600, maxLevel: 1,
      desc: 'All registers ring up 20% faster.', effects: { checkoutMult: 1.2 } },
    { id: 'signage',   name: 'LED storefront sign', icon: '💡', cost: 2200, maxLevel: 1,
      desc: '+8% foot traffic every day.', effects: { trafficMult: 1.08 } },
  ],

  // ── Random events during the day ────────────────────────────
  eventsPerDay: [2, 3],
  eventWindow: [0.12, 0.82],   // fraction of day when events may fire
  eventMinGap: 0.15,
  // Effect keys: cash, morale, rep, mood (shoppers in store), shrink ($ at cost),
  // spoil (fraction of dept backroom lost), burst (extra shoppers), buyStock {costMult},
  // mods {duration, spawnMult, checkoutMult, restock{dept}, theftMult, patienceMult,
  //       moodRate, closeLanes, demand{dept}}
  events: [
    {
      id: 'busTour', title: 'Tour bus arrival', icon: '🚌', weight: 1,
      text: 'A tour bus just unloaded about 20 eager shoppers in the parking lot.',
      choices: [
        { label: 'Welcome them in', hint: '+20 shoppers', effects: { burst: 20 },
          result: 'The doors swing open. Get those registers ready!' },
        { label: 'Welcome them and call a cashier in on overtime', hint: '+20 shoppers · $140 · faster checkout for 30s',
          effects: { burst: 20, cash: -140, mods: { duration: 30, checkoutMult: 1.35 } },
          result: 'Extra hands at the registers keep things moving.' },
        { label: 'Point them to the next town', hint: 'Reputation −3', effects: { rep: -3 },
          result: 'The bus pulls away. Someone posts about it online.' },
      ],
    },
    {
      id: 'registerGlitch', title: 'Scanner on the fritz', icon: '🧾', weight: 1,
      text: 'A register scanner keeps freezing mid-scan. The line is getting restless.',
      choices: [
        { label: 'Call the technician', hint: '$220', effects: { cash: -220 },
          result: 'Fixed in minutes. Pricey, but painless.' },
        { label: 'Reboot it and hope', hint: 'Coin flip',
          outcomes: [
            { p: 0.5, text: 'It boots right back up. Lucky!', effects: {} },
            { p: 0.5, text: 'It won’t come back. One lane is closed for a while.', effects: { mods: { duration: 30, closeLanes: 1 } } },
          ] },
        { label: 'Key items in by hand', hint: 'Checkout 30% slower for 25s',
          effects: { mods: { duration: 25, checkoutMult: 0.7 } },
          result: 'Slow going, but the lane stays open.' },
      ],
    },
    {
      id: 'spill', dept: 'grocery', title: 'Clean-up in Grocery', icon: '🧽', weight: 1,
      text: 'A jar of pickle juice shattered across a Grocery aisle.',
      choices: [
        { label: 'Pull a stocker to mop', hint: 'Grocery restocking paused 15s',
          effects: { mods: { duration: 15, restock: { grocery: 0 } } },
          result: 'Spotless, but the shelves wait.' },
        { label: 'Call the cleaning service', hint: '$90', effects: { cash: -90 },
          result: 'Handled by the pros.' },
        { label: 'Put out a cone and move on', hint: 'Shoppers grumble · slip risk',
          outcomes: [
            { p: 0.75, text: 'People step around it, grumbling.', effects: { mood: -5 } },
            { p: 0.25, text: 'Someone slipped. You comp their groceries and then some.', effects: { mood: -5, cash: -350, rep: -2 } },
          ] },
      ],
    },
    {
      id: 'shoplifter', dept: 'any', deptWeight: 'theftRisk', title: 'Suspicious shopper', icon: '🕵️', weight: 1,
      text: 'A staffer spots someone slipping {dept} items into a coat lining.',
      choices: [
        { label: 'Radio security', needs: 'security', hint: 'Theft −50% for 30s',
          effects: { mods: { duration: 30, theftMult: 0.5 } },
          result: 'Security shadows them to the door. They drop the goods and leave.' },
        { label: 'Confront them yourself', hint: 'Risky',
          outcomes: [
            { p: 0.6, text: 'They hand everything back, red-faced.', effects: { morale: 2 } },
            { p: 0.4, text: 'They bolt with the goods, and your staff are rattled.', effects: { shrink: 160, morale: -4 } },
          ] },
        { label: 'Let it go', hint: 'Lose ~$160 · word gets around',
          effects: { shrink: 160, mods: { duration: 40, theftMult: 1.6 } },
          result: 'They stroll out. You notice a few more shifty shoppers after that.' },
      ],
    },
    {
      id: 'flashDeal', dept: 'any', title: 'Supplier flash deal', icon: '📦', weight: 1,
      text: 'Your {dept} supplier has {units} surplus units at 40% off, but only if you take them all now ({cost}).',
      choices: [
        { label: 'Buy them all', hint: '{cost} into backstock', needsCash: true, effects: { buyStock: { costMult: 0.6 } },
          result: 'The truck backs up to the dock.' },
        { label: 'Pass', hint: 'No change', effects: {}, result: 'Maybe next time.' },
      ],
    },
    {
      id: 'influencer', title: 'Influencer on the floor', icon: '📱', weight: 1,
      text: 'A local influencer with a big following is filming a “haul” video in your store.',
      choices: [
        { label: 'VIP treatment and freebies', hint: '$150 · probably good press',
          outcomes: [
            { p: 0.7, text: 'They rave about Oakbin. Followers start showing up!', effects: { cash: -150, rep: 4, mods: { duration: 25, spawnMult: 1.4 } } },
            { p: 0.3, text: 'The video is fine. Nobody watches it.', effects: { cash: -150, rep: 1 } },
          ] },
        { label: 'Leave them to it', hint: 'Depends on what they see',
          outcomes: [
            { p: 0.5, text: 'They liked the selection. Nice shout-out.', effects: { rep: 2 } },
            { p: 0.5, text: 'They filmed the checkout lines. Ouch.', effects: { rep: -2 } },
          ] },
        { label: 'Ask them to stop filming', hint: 'Reputation −1',
          effects: { rep: -1 }, result: 'They leave, a little miffed.' },
      ],
    },
    {
      id: 'squabble', title: 'Break-room standoff', icon: '😤', weight: 1,
      text: 'Two cashiers are arguing loudly about who gets the next break.',
      choices: [
        { label: 'Give everyone an extra break', hint: 'Morale +5 · checkout slower 20s',
          effects: { morale: 5, mods: { duration: 20, checkoutMult: 0.8 } }, result: 'Tempers cool. Lines grow a bit.' },
        { label: 'Tell them to get back to work', hint: 'Morale −5', effects: { morale: -5 },
          result: 'They go back, grumbling.' },
        { label: 'Buy pizza for the team', hint: '$90 · morale +6', effects: { cash: -90, morale: 6 },
          result: 'Nothing settles an argument like pepperoni.' },
      ],
    },
    {
      id: 'acFail', title: 'The AC just died', icon: '🥵', weight: 1,
      text: 'The air conditioning cut out and the store is warming up fast.',
      choices: [
        { label: 'Emergency repair', hint: '$400', effects: { cash: -400 }, result: 'Cool air returns.' },
        { label: 'Hand out free cold water', hint: '$60 · shoppers +3 mood, slow decline',
          effects: { cash: -60, mood: 3, mods: { duration: 30, moodRate: -0.15 } }, result: 'Shoppers appreciate the gesture.' },
        { label: 'Tough it out', hint: 'Shoppers sweat · morale −3',
          effects: { morale: -3, mods: { duration: 35, moodRate: -0.5 } }, result: 'Everyone is sticky and cranky.' },
      ],
    },
    {
      id: 'consoleDrop', dept: 'electronics', title: 'Surprise console restock', icon: '🎮', weight: 1,
      text: 'Word is out that you have the new GameBox in stock. A crowd is heading for Electronics.',
      choices: [
        { label: 'Let the rush happen', hint: 'Electronics demand ×2.5 for 30s · theft ↑',
          effects: { mods: { duration: 30, demand: { electronics: 2.5 }, theftMult: 1.4 } }, result: 'Here they come!' },
        { label: 'Rush plus an off-duty guard', hint: '$120 · demand ×2.5 · theft ↓',
          effects: { cash: -120, mods: { duration: 30, demand: { electronics: 2.5 }, theftMult: 0.6 } }, result: 'Orderly chaos.' },
        { label: 'Say you’re sold out', hint: 'Reputation −2', effects: { rep: -2 }, result: 'The crowd disperses, disappointed.' },
      ],
    },
    {
      id: 'freezer', dept: 'grocery', title: 'Freezer making noises', icon: '🧊', weight: 1,
      text: 'The grocery freezer is grinding and the temperature is creeping up.',
      choices: [
        { label: 'Emergency repair', hint: '$300', effects: { cash: -300 }, result: 'Purring like new.' },
        { label: 'Wait and see', hint: 'Gamble with backstock',
          outcomes: [
            { p: 0.5, text: 'It settles back down. Phew.', effects: {} },
            { p: 0.5, text: 'It fails. You toss 30% of Grocery backstock.', effects: { spoil: 0.3, rep: -1 } },
          ] },
      ],
    },
  ],

  // ── World layout (simulation units, not pixels) ─────────────
  layout: {
    width: 120, height: 88,
    zoneLeft: 3, zoneRight: 117, zoneTop: 3, zoneBottom: 58,
    maxCols: 3,
    corridorY: 62,
    checkoutY: 76,
    laneStartX: 8, laneMaxStep: 9, laneSpanX: 84,
    entranceX: 113, exitX: 101,
  },
};
