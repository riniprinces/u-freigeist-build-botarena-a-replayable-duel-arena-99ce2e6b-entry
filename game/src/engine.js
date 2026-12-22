// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
//
// Rules implemented here, exactly as briefed:
//   * A duel is one sequence of 30 delivery orders, played twice (two legs)
//     with the bots' seats swapped. Capacity resets to 24 each leg; scores
//     accumulate across both legs. Higher total wins; equal totals draw.
//   * Each order needs 1-5 capacity units and pays at most 8-28 points
//     (its price ceiling).
//   * Each bot starts a leg with 24 capacity units and sees the order size,
//     the ceiling and its own remaining capacity, then submits one hidden
//     integer bid or passes.
//   * A bid is valid only above the bot's cost (3 points per capacity unit),
//     not above the ceiling, and only with enough capacity left.
//   * Lowest valid bid wins. Equal bids: seat A wins the tie. Because the
//     seats swap in leg 2, each bot holds seat A for one leg, so the fixed
//     seat priority balances out over the duel.
//   * The winner spends the capacity and earns its own bid minus its cost.
//   * An order with no valid bid goes to nobody.
//
// Determinism: orders and every bot's rng derive from the duel seed alone.
// Same seed + same two bots = exactly the same duel log, byte for byte.

import { BOT_BY_ID, BOTS } from './bots.js';

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const LEADERBOARD_SEEDS = ['arena-01', 'arena-02', 'arena-03', 'arena-04', 'arena-05', 'arena-06'];
export const COMPARE_SEEDS = ['vergleich-1', 'vergleich-2', 'vergleich-3', 'vergleich-4',
  'vergleich-5', 'vergleich-6', 'vergleich-7', 'vergleich-8'];

// --- deterministic randomness: xmur3 seed hash + mulberry32 stream --------
export function seedHash(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export function rngFromSeed(seed) {
  let a = seedHash(String(seed))();
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel, from the seed alone. Both legs use this sequence.
export function ordersForSeed(seed) {
  const rng = rngFromSeed('botarena/orders/' + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(rng() * 5),        // 1..5 capacity units
      ceiling: 8 + Math.floor(rng() * 21),    // 8..28 points
    });
  }
  return orders;
}

// --- bid validation ---------------------------------------------------------
export function validateBid(bid, order, capacityLeft) {
  const cost = COST_PER_UNIT * order.size;
  if (bid === null || bid === undefined) return { valid: false, passed: true, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, passed: false, reason: 'bid ' + bid + ' is not an integer' };
  if (capacityLeft < order.size) {
    return { valid: false, passed: false, reason: 'only ' + capacityLeft + ' capacity left, order needs ' + order.size };
  }
  if (bid <= cost) return { valid: false, passed: false, reason: 'bid ' + bid + ' is not above cost ' + cost };
  if (bid > order.ceiling) return { valid: false, passed: false, reason: 'bid ' + bid + ' is above ceiling ' + order.ceiling };
  return { valid: true, passed: false, reason: 'valid' };
}

// --- one leg ----------------------------------------------------------------
function runLeg(orders, seatA, seatB, leg, seed, scores) {
  const capacity = { [seatA.id]: START_CAPACITY, [seatB.id]: START_CAPACITY };
  const history = [];
  const entries = [];
  for (const order of orders) {
    const cost = COST_PER_UNIT * order.size;
    const seats = [['A', seatA], ['B', seatB]];
    const bids = {};
    for (const [seat, bot] of seats) {
      const state = {
        botId: bot.id,
        order: { index: order.index, size: order.size, ceiling: order.ceiling },
        cost,
        capacityLeft: capacity[bot.id],
        ordersLeft: ORDERS_PER_LEG - order.index + 1,
        leg,
        seat,
        history: history.slice(),
        rng: rngFromSeed('botarena/bot/' + seed + '/' + leg + '/' + order.index + '/' + bot.id),
      };
      let raw = null;
      try { raw = bot.bid(state); } catch (err) { raw = null; }
      const verdict = validateBid(raw, order, capacity[bot.id]);
      let note = verdict.reason;
      if (raw === null || raw === undefined) {
        if (capacity[bot.id] < order.size) note = 'only ' + capacity[bot.id] + ' capacity left, order needs ' + order.size;
        else if (order.ceiling <= cost) note = 'ceiling ' + order.ceiling + ' leaves no bid above cost ' + cost;
        else note = 'passed by choice';
      }
      bids[seat] = { bot: bot.id, bid: raw === undefined ? null : raw, valid: verdict.valid, note };
    }
    // Lowest valid bid wins; seat A takes ties.
    let winnerSeat = null;
    if (bids.A.valid && bids.B.valid) winnerSeat = bids.A.bid <= bids.B.bid ? 'A' : 'B';
    else if (bids.A.valid) winnerSeat = 'A';
    else if (bids.B.valid) winnerSeat = 'B';

    let points = 0;
    let winner = null;
    if (winnerSeat) {
      winner = bids[winnerSeat].bot;
      points = bids[winnerSeat].bid - cost;
      capacity[winner] -= order.size;
      scores[winner] += points;
    }
    const entry = {
      step: (leg - 1) * ORDERS_PER_LEG + order.index,
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      seatA: seatA.id,
      seatB: seatB.id,
      bids,
      winner,
      winnerSeat,
      points,
      capacityAfter: { ...capacity },
      scoreAfter: { ...scores },
      reason: explainEntry({ order, cost, bids, winnerSeat, seatA, seatB }),
    };
    entries.push(entry);
    history.push({
      index: order.index, size: order.size, ceiling: order.ceiling,
      bids: { [seatA.id]: bids.A.bid, [seatB.id]: bids.B.bid },
      winner, points,
    });
  }
  return entries;
}

// Plain-language why for one order, shown in Arena and Replay.
export function explainEntry({ order, cost, bids, winnerSeat, seatA, seatB }) {
  const name = (seat) => (seat === 'A' ? seatA.name : seatB.name);
  const a = bids.A, b = bids.B;
  if (!a.valid && !b.valid) {
    const why = (x, seat) => name(seat) + (x.bid === null ? ' passed' + (x.note === 'passed by choice' ? ' by choice' : ': ' + x.note) : ' bid ' + x.bid + ' (' + x.note + ')');
    return 'Nobody wins: ' + why(a, 'A') + ', ' + why(b, 'B') + '.';
  }
  if (a.valid && b.valid) {
    if (a.bid === b.bid) {
      return 'Tie at ' + a.bid + ' — seat priority gives it to ' + name(winnerSeat) +
        ' (seat ' + winnerSeat + '). Seats swap in leg 2, so it balances.';
    }
    const loserSeat = winnerSeat === 'A' ? 'B' : 'A';
    return name(winnerSeat) + ' bid ' + bids[winnerSeat].bid + ' < ' + name(loserSeat) + ' ' +
      bids[loserSeat].bid + ' — lowest valid bid wins, earns ' +
      (bids[winnerSeat].bid - cost) + ' (bid − cost ' + cost + ').';
  }
  const loserSeat = winnerSeat === 'A' ? 'B' : 'A';
  const loser = bids[loserSeat];
  const loserWhy = loser.bid === null
    ? name(loserSeat) + ' passed: ' + loser.note
    : name(loserSeat) + '\u2019s bid ' + loser.bid + ' was invalid: ' + loser.note;
  return name(winnerSeat) + ' wins unopposed at ' + bids[winnerSeat].bid + '. ' + loserWhy + '.';
}

// --- a full duel: two legs, seats swapped -----------------------------------
export function runDuel(botAId, botBId, seed) {
  const botA = BOT_BY_ID[botAId];
  const botB = BOT_BY_ID[botBId];
  if (!botA || !botB) throw new Error('Unknown bot: ' + (!botA ? botAId : botBId));
  const cleanSeed = String(seed ?? 'arena-01');
  const orders = ordersForSeed(cleanSeed);
  const scores = { [botAId]: 0, [botBId]: 0 };
  const leg1 = runLeg(orders, botA, botB, 1, cleanSeed, scores);
  const leg2 = runLeg(orders, botB, botA, 2, cleanSeed, scores); // seats swapped
  const entries = [...leg1, ...leg2];
  const totals = { [botAId]: scores[botAId], [botBId]: scores[botBId] };
  const winner = totals[botAId] === totals[botBId] ? null
    : totals[botAId] > totals[botBId] ? botAId : botBId;
  const duel = {
    format: 'botarena-duel-log/v1',
    seed: cleanSeed,
    bots: [botAId, botBId],
    orders,
    entries,
    totals,
    winner,
  };
  duel.hash = duelLogHash(duel);
  return duel;
}

// --- canonical log + short hash (FNV-1a, two lanes, synchronous) ------------
export function canonicalDuelLog(duel) {
  return JSON.stringify({
    format: duel.format,
    seed: duel.seed,
    bots: duel.bots,
    orders: duel.orders.map((o) => [o.size, o.ceiling]),
    entries: duel.entries.map((e) => [
      e.leg, e.index, e.bids.A.bot, e.bids.A.bid, e.bids.B.bot, e.bids.B.bid,
      e.winner, e.points,
    ]),
    totals: duel.totals,
    winner: duel.winner,
  });
}

export function fnv1aHex(text) {
  const lane = (offset) => {
    let h = offset >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= (text.charCodeAt(i) >> 8) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return lane(0x811c9dc5) + lane(0x1000193 ^ 0x811c9dc5);
}

export function duelLogHash(duel) {
  return fnv1aHex(canonicalDuelLog(duel));
}

export function shortHash(hash) {
  return String(hash).slice(0, 12);
}

// --- export / import of a full duel log as JSON -----------------------------
export function exportDuelLogJson(duel) {
  return JSON.stringify({ ...duel, hash: duelLogHash(duel) }, null, 2);
}

export function importDuelLogJson(text) {
  const duel = JSON.parse(text);
  if (!duel || duel.format !== 'botarena-duel-log/v1') {
    throw new Error('Not a botarena-duel-log/v1 document.');
  }
  if (!Array.isArray(duel.entries) || duel.entries.length !== ORDERS_PER_LEG * 2) {
    throw new Error('Duel log must hold ' + ORDERS_PER_LEG * 2 + ' entries (2 legs x 30 orders).');
  }
  const recomputed = duelLogHash(duel);
  return { duel, hashOk: recomputed === duel.hash, recomputed };
}

// --- leaderboard: round-robin over fixed seeds, both starting seats --------
export function runLeaderboard(seeds = LEADERBOARD_SEEDS) {
  const table = new Map(BOTS.map((b) => [b.id, {
    bot: b.id, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const matrix = {};
  let duels = 0;
  for (let i = 0; i < BOTS.length; i++) {
    for (let j = i + 1; j < BOTS.length; j++) {
      const x = BOTS[i].id, y = BOTS[j].id;
      matrix[x + '|' + y] = { wins: 0, draws: 0, losses: 0 };
      for (const seed of seeds) {
        for (const [a, b] of [[x, y], [y, x]]) { // both starting seat orders
          const duel = runDuel(a, b, seed);
          duels++;
          for (const id of [a, b]) {
            const row = table.get(id);
            const other = id === a ? b : a;
            row.played++;
            row.scoreFor += duel.totals[id];
            row.scoreAgainst += duel.totals[other];
            if (duel.winner === id) { row.wins++; row.points += 3; }
            else if (duel.winner === null) { row.draws++; row.points += 1; }
            else row.losses++;
          }
          const cell = matrix[x + '|' + y];
          if (duel.winner === x) cell.wins++;
          else if (duel.winner === y) cell.losses++;
          else cell.draws++;
        }
      }
    }
  }
  const rows = [...table.values()].sort((p, q) =>
    q.points - p.points || q.wins - p.wins || (q.scoreFor - q.scoreAgainst) - (p.scoreFor - p.scoreAgainst));
  return { rows, matrix, seeds, duels };
}

// --- version comparison: X and Y vs the same opponents on the same seeds ---
export function runComparison(versionX, versionY, opponents, seeds = COMPARE_SEEDS) {
  const summary = {};
  for (const v of [versionX, versionY]) {
    summary[v] = { version: v, played: 0, wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0 };
  }
  const changed = [];
  const perOpponent = [];
  for (const opponent of opponents) {
    const line = { opponent, xScore: 0, yScore: 0, xWins: 0, yWins: 0, draws: 0 };
    for (const seed of seeds) {
      const duelX = runDuel(versionX, opponent, seed);
      const duelY = runDuel(versionY, opponent, seed);
      for (const [version, duel] of [[versionX, duelX], [versionY, duelY]]) {
        const s = summary[version];
        s.played++;
        s.scoreFor += duel.totals[version];
        s.scoreAgainst += duel.totals[opponent];
        if (duel.winner === version) s.wins++;
        else if (duel.winner === null) s.draws++;
        else s.losses++;
      }
      line.xScore += duelX.totals[versionX];
      line.yScore += duelY.totals[versionY];
      if (duelX.winner === versionX) line.xWins++;
      if (duelY.winner === versionY) line.yWins++;
      if (duelX.winner === null && duelY.winner === null) line.draws++;
      // Orders whose outcome changed between the two versions.
      for (let k = 0; k < duelX.entries.length; k++) {
        const ex = duelX.entries[k], ey = duelY.entries[k];
        const roleX = ex.winner === versionX ? 'version' : ex.winner === opponent ? 'opponent' : 'none';
        const roleY = ey.winner === versionY ? 'version' : ey.winner === opponent ? 'opponent' : 'none';
        const ptsX = roleX === 'version' ? ex.points : roleX === 'opponent' ? -ex.points : 0;
        const ptsY = roleY === 'version' ? ey.points : roleY === 'opponent' ? -ey.points : 0;
        if (roleX !== roleY || ptsX !== ptsY) {
          changed.push({
            seed, opponent, leg: ex.leg, index: ex.index, size: ex.size, ceiling: ex.ceiling,
            before: roleX, after: roleY, swing: ptsY - ptsX,
            detail: describeChange(roleX, roleY, ex, ey, versionX, versionY, opponent),
          });
        }
      }
    }
    perOpponent.push(line);
  }
  return { summary, perOpponent, changed, seeds };
}

function describeChange(roleX, roleY, ex, ey, versionX, versionY, opponent) {
  const label = (role, version) => role === 'version' ? BOT_BY_ID[version].name
    : role === 'opponent' ? BOT_BY_ID[opponent].name : 'nobody';
  const pts = (e) => e.winner ? ' +' + e.points : '';
  return label(roleX, versionX) + pts(ex) + ' \u2192 ' + label(roleY, versionY) + pts(ey);
}
