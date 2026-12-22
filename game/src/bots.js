// BotArena bot interface and the built-in bots.
//
// A bot is a plain object { id, name, tagline, colour, bid(state) }.
// bid(state) returns an integer bid, or null to pass. The state a bot may
// see is exactly the public state of the duel:
//
//   state = {
//     order: { index, size, ceiling },  // this delivery order (index 1..30)
//     cost,                             // 3 points per capacity unit
//     capacityLeft,                     // the bot's OWN remaining capacity
//     ordersLeft,                       // orders left in this leg, incl. this one
//     leg,                              // 1 or 2 (seats swap in leg 2)
//     seat,                             // 'A' or 'B' (seat A wins ties)
//     history,                          // public past orders of this leg:
//                                       // [{index,size,ceiling,bids,winner,points}]
//     rng,                              // deterministic () => [0,1), seeded from
//                                       // duel seed + leg + order + bot id
//   }
//
// A bot never sees the opponent's hidden bid or remaining capacity.
// Every built-in bot below is deterministic: the only randomness anywhere
// comes from state.rng, never from the built-in random or the clock.

// Clamp a desired bid into the legal window, or pass when no legal bid exists.
export function legalBid(state, desired) {
  const { size, ceiling } = state.order;
  if (state.capacityLeft < size) return null;      // not enough capacity
  if (ceiling <= state.cost) return null;          // no bid above cost fits
  const bid = Math.round(desired);
  return Math.min(ceiling, Math.max(state.cost + 1, bid));
}

// Headroom: the most profit this order could ever pay (ceiling minus cost).
export function headroom(state) {
  return state.order.ceiling - state.cost;
}

// Profit density: best possible profit per capacity unit spent.
export function density(state) {
  return headroom(state) / state.order.size;
}

export const BOTS = [
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Bids low to win volume: cost + 2 on almost every order.',
    colour: '#ffb454',
    bid(state) {
      if (headroom(state) < 1) return null;
      // One extra point on big orders, where rivals hesitate to spend.
      return legalBid(state, state.cost + (state.order.size >= 4 ? 3 : 2));
    },
  },
  {
    id: 'marge-v1',
    name: 'Marge v1',
    tagline: 'Bids for margin: asks for 38% of the headroom, skips thin orders.',
    colour: '#4dd0a6',
    bid(state) {
      if (headroom(state) < 4) return null;
      if (density(state) < 0.9 && state.ordersLeft > 8) return null;
      return legalBid(state, state.cost + Math.max(2, Math.round(headroom(state) * 0.38)));
    },
  },
  {
    id: 'marge-v2',
    name: 'Marge v2',
    tagline: 'Marge, retuned: prices by profit density and capacity pressure.',
    colour: '#2ee6a8',
    bid(state) {
      const pressure = state.capacityLeft / Math.max(1, state.ordersLeft);
      // Skip low-density orders while there is still time to find better ones.
      if (density(state) < 1.45 && state.ordersLeft > 7) return null;
      if (headroom(state) < 2) return null;
      // Capacity-rich: shade the bid down to win. Capacity-poor: hold margin.
      const share = pressure > 1.1 ? 0.18 : pressure > 0.7 ? 0.24 : 0.34;
      return legalBid(state, state.cost + Math.max(1, Math.round(headroom(state) * share)));
    },
  },
  {
    id: 'taktik',
    name: 'Taktik',
    tagline: 'Adapts to remaining capacity, orders left and the rival\u2019s past bids.',
    colour: '#6ea8ff',
    bid(state) {
      if (headroom(state) < 1) return null;
      const pressure = state.capacityLeft / Math.max(1, state.ordersLeft);
      // Learn the rival's typical winning bid from public history.
      const rivalWins = state.history.filter((h) => h.winner && h.winner !== state.botId);
      let target = null;
      if (rivalWins.length >= 2) {
        const bids = rivalWins.map((h) => h.bids[h.winner]).filter((b) => typeof b === 'number');
        if (bids.length) target = Math.round(bids.reduce((a, b) => a + b, 0) / bids.length) - 1;
      }
      if (pressure < 0.8 && density(state) < 1.1 && state.ordersLeft > 5) return null;
      const share = pressure > 1.2 ? 0.1 : pressure > 0.8 ? 0.2 : 0.34;
      let desired = state.cost + Math.max(1, Math.round(headroom(state) * share));
      if (target !== null && target > state.cost) desired = Math.min(desired, target);
      return legalBid(state, desired);
    },
  },
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    tagline: 'Seeded pseudo-random bids. Same seed, same chaos, every time.',
    colour: '#c792ff',
    bid(state) {
      if (headroom(state) < 1) return null;
      if (state.rng() < 0.15) return null; // passes about one order in seven
      const span = Math.max(1, Math.floor(headroom(state) * 0.7));
      return legalBid(state, state.cost + 1 + Math.floor(state.rng() * span));
    },
  },
  {
    id: 'snip',
    name: 'Snip',
    tagline: 'A sniper: waits in silence for high ceilings, then strikes cheap.',
    colour: '#ff7a90',
    bid(state) {
      const rich = headroom(state) >= 9 || density(state) >= 2.8;
      const late = state.ordersLeft <= 5 && headroom(state) >= 3;
      if (!rich && !late) return null;
      return legalBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * 0.45)));
    },
  },
  {
    id: 'haushalt',
    name: 'Haushalt',
    tagline: 'Budgets capacity across the leg like a household ledger.',
    colour: '#ffd166',
    bid(state) {
      if (headroom(state) < 2) return null;
      // Fair share of capacity per remaining order; spend faster only on value.
      const fairShare = state.capacityLeft / Math.max(1, state.ordersLeft);
      if (state.order.size > fairShare * 2.2 && density(state) < 1.8 && state.ordersLeft > 6) return null;
      const share = density(state) >= 2 ? 0.42 : 0.52;
      return legalBid(state, state.cost + Math.max(1, Math.round(headroom(state) * share)));
    },
  },
];

export const BOT_BY_ID = Object.fromEntries(BOTS.map((b) => [b.id, b]));

// Register your own bot: push an object with the shape above into BOTS
// (see the Developer screen for a worked example). It then appears in the
// Arena, Replay, Leaderboard and Version comparison automatically.
export function registerBot(bot) {
  if (!bot || typeof bot.bid !== 'function' || !bot.id || !bot.name) {
    throw new Error('A bot needs { id, name, bid(state) }.');
  }
  BOTS.push(bot);
  BOT_BY_ID[bot.id] = bot;
  return bot;
}
