// BotArena interface: Arena, Replay, Leaderboard, Version comparison,
// Developer. Every screen is driven by the real engine in engine.js and
// the real bots in bots.js — nothing here is hard-coded results.

import { BOTS, BOT_BY_ID } from './bots.js';
import {
  runDuel, runLeaderboard, runComparison, shortHash,
  exportDuelLogJson, importDuelLogJson, duelLogHash,
  LEADERBOARD_SEEDS, COMPARE_SEEDS, START_CAPACITY,
} from './engine.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const botName = (id) => (BOT_BY_ID[id] ? BOT_BY_ID[id].name : id);
const botColour = (id) => (BOT_BY_ID[id] ? BOT_BY_ID[id].colour : '#94a3bf');
const botTagline = (id) => (BOT_BY_ID[id] ? BOT_BY_ID[id].tagline : 'Imported bot.');
const initials = (id) => botName(id).replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();

const SEED_WORDS = ['duell-07', 'arena-42', 'lieferung-3', 'finale-99', 'kapazitaet-24',
  'gebot-12', 'runde-5', 'sprint-vs-marge', 'seed-2026', 'tiebreak-1'];

const params = new URLSearchParams(location.hash.replace(/^#/, ''));
const state = {
  screen: params.get('screen') || 'arena',
  arena: {
    a: params.get('a') || 'sprint',
    b: params.get('b') || 'marge-v2',
    seed: params.get('seed') || 'duell-07',
    step: clampStep(params.get('step')),
    playing: params.get('autoplay') === '1',
    duel: null,
  },
  replay: {
    a: params.get('a') || 'taktik',
    b: params.get('b') || 'snip',
    seed: params.get('seed') || 'arena-01',
    step: clampStep(params.get('step') ?? '23'),
    playing: false,
    duel: null,
    importedNote: '',
  },
  compare: {
    x: params.get('x') || 'marge-v1',
    y: params.get('y') || 'marge-v2',
    opponents: ['sprint', 'taktik', 'snip'],
  },
  recent: [
    { seed: 'arena-01', a: 'taktik', b: 'snip' },
    { seed: 'duell-07', a: 'sprint', b: 'marge-v2' },
    { seed: 'finale-99', a: 'zufall-fix', b: 'haushalt' },
    { seed: 'tiebreak-1', a: 'marge-v1', b: 'marge-v2' },
  ],
  leaderboard: null,
  timer: null,
};

function clampStep(v) {
  const n = parseInt(v ?? '0', 10);
  return Number.isFinite(n) ? Math.max(0, Math.min(60, n)) : 0;
}

function botOptions(selected) {
  return BOTS.map((b) =>
    '<option value="' + b.id + '"' + (b.id === selected ? ' selected' : '') + '>' +
    esc(b.name) + '</option>').join('');
}

// ---------------------------------------------------------------- identity
function identityHtml(duel, big) {
  return '<div class="identity' + (big ? ' big' : '') + '">' +
    '<div><div class="lab">Duel seed</div><div class="seed">' + esc(duel.seed) + '</div></div>' +
    '<div><div class="lab">Duel-log hash</div><div class="hash">#' + shortHash(duel.hash) + '</div></div>' +
    '<div class="note">Same seed + same two bots = exactly this log, every time. ' +
    'The hash covers the seed, both bots, all 60 bids and the totals.</div></div>';
}

// ------------------------------------------------------------------- stage
function scoresAt(duel, step) {
  if (step === 0) return { [duel.bots[0]]: 0, [duel.bots[1]]: 0 };
  return duel.entries[step - 1].scoreAfter;
}
function capacityAt(duel, step) {
  if (step === 0) return { [duel.bots[0]]: START_CAPACITY, [duel.bots[1]]: START_CAPACITY };
  return duel.entries[step - 1].capacityAfter;
}
function legScores(duel, step) {
  const leg1End = duel.entries[29].scoreAfter;
  const now = scoresAt(duel, step);
  const out = {};
  for (const id of duel.bots) {
    out[id] = step <= 30
      ? { leg1: now[id], leg2: 0 }
      : { leg1: leg1End[id], leg2: now[id] - leg1End[id] };
  }
  return out;
}

function botCardHtml(duel, step, botId) {
  const entry = step > 0 ? duel.entries[step - 1] : null;
  const next = step < 60 ? duel.entries[step] : null;
  const shown = entry || next;
  const seat = shown ? (shown.seatA === botId ? 'A' : 'B') : (duel.bots[0] === botId ? 'A' : 'B');
  const bidInfo = entry ? entry.bids[seat] : null;
  const score = scoresAt(duel, step)[botId];
  const cap = capacityAt(duel, step)[botId];
  const legs = legScores(duel, step)[botId];
  const won = entry && entry.winner === botId;
  let pips = '';
  for (let i = 0; i < START_CAPACITY; i++) {
    const spentNow = won && i >= cap && i < cap + entry.size;
    pips += '<span class="pip' + (i < cap ? ' full' : '') + (spentNow ? ' spent-now' : '') + '"></span>';
  }
  let bidHtml;
  if (!entry) {
    bidHtml = '<div class="bidtop"><span class="bidval pass">sealed</span>' +
      '<span class="bidnote">press play or step forward to reveal both bids</span></div>' +
      '<div class="bidbar"></div><div class="bar-scale"><span>cost</span><span>ceiling</span></div>';
  } else if (bidInfo.bid === null) {
    bidHtml = '<div class="bidtop"><span class="bidval pass">pass</span>' +
      '<span class="bidnote">' + esc(bidInfo.note) + '</span></div>' +
      '<div class="bidbar"></div><div class="bar-scale"><span>cost ' + entry.cost +
      '</span><span>ceiling ' + entry.ceiling + '</span></div>';
  } else {
    const pct = Math.max(0, Math.min(100, (bidInfo.bid / entry.ceiling) * 100));
    const costPct = (entry.cost / entry.ceiling) * 100;
    bidHtml = '<div class="bidtop"><span class="bidval">' + bidInfo.bid + '</span>' +
      '<span class="bidnote">' + (bidInfo.valid
        ? 'valid bid &middot; profit if won: ' + (bidInfo.bid - entry.cost)
        : 'invalid: ' + esc(bidInfo.note)) + '</span></div>' +
      '<div class="bidbar"><div class="bidfill" style="width:' + pct + '%"></div>' +
      '<div class="costmark" style="left:' + costPct + '%" title="cost"></div></div>' +
      '<div class="bar-scale"><span>0</span><span>cost ' + entry.cost + '</span>' +
      '<span>ceiling ' + entry.ceiling + '</span></div>';
  }
  return '<article class="botcard' + (won ? ' winner' : '') + '" style="--bot:' + botColour(botId) + '">' +
    (won ? '<span class="won-tag">wins +' + entry.points + '</span>' : '') +
    '<div class="bothead"><div class="avatar">' + initials(botId) + '</div>' +
    '<div><div class="botname">' + esc(botName(botId)) + '</div>' +
    '<span class="seat">seat ' + seat + (seat === 'A' ? ' &middot; wins ties' : '') +
    ' &middot; leg ' + (shown ? shown.leg : 1) + '</span></div></div>' +
    '<p class="tagline">' + esc(botTagline(botId)) + '</p>' +
    '<div class="scorerow"><span class="score">' + score + '</span>' +
    '<span class="score-lab">points<br>total</span>' +
    '<span class="legscore">leg 1: ' + legs.leg1 + '<br>leg 2: ' + legs.leg2 + '</span></div>' +
    '<div class="pips" title="capacity">' + pips + '</div>' +
    '<div class="cap-lab">capacity left this leg: ' + cap + ' / ' + START_CAPACITY + '</div>' +
    '<div class="bidbox">' + bidHtml + '</div></article>';
}

function orderCardHtml(duel, step) {
  const entry = step > 0 ? duel.entries[step - 1] : duel.entries[0];
  let boxes = '';
  for (let i = 1; i <= 5; i++) boxes += '<span class="' + (i <= entry.size ? 'on' : '') + '">' + i + '</span>';
  const verdict = step === 0 ? 'sealed bids, not yet revealed'
    : entry.winner ? esc(botName(entry.winner)) + ' takes it for +' + entry.points
    : 'nobody takes this order';
  return '<article class="ordercard">' +
    '<span class="legpill">LEG ' + entry.leg + ' of 2' + (entry.leg === 2 ? ' &middot; seats swapped' : '') + '</span>' +
    '<div class="orderno">Delivery order ' + entry.index + ' / 30</div>' +
    '<div class="orderbig">' + entry.size + ' <small>capacity units</small></div>' +
    '<div class="sizeboxes">' + boxes + '</div>' +
    '<div class="ordermeta">price ceiling <b>' + entry.ceiling + ' pts</b><br>' +
    'cost <b>' + entry.cost + ' pts</b> (3 &times; ' + entry.size + ')<br>' +
    'best possible profit <b>' + Math.max(0, entry.ceiling - entry.cost) + ' pts</b></div>' +
    '<div class="vs">VS</div><div class="muted small">' + verdict + '</div></article>';
}

function sparklineHtml(duel, step) {
  const W = 640, H = 150, pad = 26;
  const maxScore = Math.max(10, ...duel.entries.map((e) =>
    Math.max(e.scoreAfter[duel.bots[0]], e.scoreAfter[duel.bots[1]])));
  const line = (botId) => {
    const pts = ['0,' + (H - pad)];
    duel.entries.forEach((e, i) => {
      const x = pad + ((i + 1) / 60) * (W - pad * 2);
      const y = H - pad - (e.scoreAfter[botId] / maxScore) * (H - pad * 2);
      pts.push(x.toFixed(1) + ',' + y.toFixed(1));
    });
    return pts.join(' ');
  };
  const nowX = pad + (step / 60) * (W - pad * 2);
  const legX = pad + 0.5 * (W - pad * 2);
  return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" role="img" ' +
    'aria-label="Running score per order">' +
    '<line x1="' + legX + '" y1="8" x2="' + legX + '" y2="' + (H - pad) + '" stroke="#33436b" stroke-dasharray="4 4"/>' +
    '<text x="' + (legX + 6) + '" y="20" fill="#647391" font-size="11">leg 2, seats swapped</text>' +
    '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" stroke="#26314d"/>' +
    duel.bots.map((id) => '<polyline fill="none" stroke="' + botColour(id) +
      '" stroke-width="3" stroke-linejoin="round" points="' + line(id) + '"/>').join('') +
    '<line x1="' + nowX + '" y1="8" x2="' + nowX + '" y2="' + (H - pad) + '" stroke="#ffffff" stroke-width="1.5" opacity=".65"/>' +
    '<text x="' + pad + '" y="' + (H - 6) + '" fill="#647391" font-size="11">order 1</text>' +
    '<text x="' + (W - pad - 52) + '" y="' + (H - 6) + '" fill="#647391" font-size="11">order 30 &times;2</text>' +
    '</svg><div class="legend">' + duel.bots.map((id) =>
      '<span><span class="dot" style="background:' + botColour(id) + '"></span>' +
      esc(botName(id)) + ' &mdash; running total</span>').join('') +
    '<span class="faint">white line = current step</span></div>';
}

function stripHtml(duel, step, screen) {
  const cells = (leg) => duel.entries.filter((e) => e.leg === leg).map((e) => {
    const colour = e.winner ? botColour(e.winner) : '#141c2e';
    const ink = e.winner ? '#0b0f17' : '#647391';
    return '<button class="cell' + (e.step === step ? ' now' : '') + '" data-jump="' + e.step +
      '" data-screen="' + screen + '" title="Leg ' + e.leg + ' order ' + e.index + ': ' +
      esc(e.reason) + '" style="background:' + colour + ';color:' + ink + '">' + e.index + '</button>';
  }).join('');
  return '<div class="strip-lab"><span>LEG 1 &middot; ' + esc(botName(duel.bots[0])) +
    ' in seat A</span><span>click any order to jump</span></div>' +
    '<div class="strip">' + cells(1) + '</div>' +
    '<div class="strip-lab"><span>LEG 2 &middot; seats swapped, ' + esc(botName(duel.bots[1])) +
    ' in seat A, same 30 orders</span><span>colour = order winner</span></div>' +
    '<div class="strip">' + cells(2) + '</div>';
}

function logHtml(duel, step, screen) {
  const rows = duel.entries.map((e) => {
    const bid = (seat) => e.bids[seat].bid === null ? 'pass' : e.bids[seat].bid;
    return '<tr class="clickable' + (e.step === step ? ' now' : '') + '" data-jump="' + e.step +
      '" data-screen="' + screen + '"><td class="mono">L' + e.leg + ' #' + e.index + '</td>' +
      '<td class="num">' + e.size + 'u / ' + e.ceiling + '</td>' +
      '<td>' + esc(botName(e.seatA)) + ' <b>' + bid('A') + '</b></td>' +
      '<td>' + esc(botName(e.seatB)) + ' <b>' + bid('B') + '</b></td>' +
      '<td>' + (e.winner
        ? '<span class="dot" style="background:' + botColour(e.winner) + '"></span>' +
          esc(botName(e.winner)) + ' +' + e.points
        : '<span class="faint">nobody</span>') + '</td>' +
      '<td class="num mono">' + e.scoreAfter[duel.bots[0]] + ' : ' + e.scoreAfter[duel.bots[1]] + '</td></tr>';
  }).join('');
  return '<div class="logwrap"><table><thead><tr><th>Order</th><th class="num">Size / ceiling</th>' +
    '<th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th class="num">Score</th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></div>';
}

function transportHtml(view, screen) {
  const step = view.step;
  return '<div class="transport">' +
    '<button class="btn" data-act="start" data-screen="' + screen + '" ' + (step === 0 ? 'disabled' : '') + '>|&larr; Start</button>' +
    '<button class="btn" data-act="back" data-screen="' + screen + '" ' + (step === 0 ? 'disabled' : '') + '>&larr; Step back</button>' +
    '<button class="btn primary" data-act="play" data-screen="' + screen + '">' +
      (view.playing ? '&#10073;&#10073; Pause' : '&#9654; Play') + '</button>' +
    '<button class="btn" data-act="fwd" data-screen="' + screen + '" ' + (step === 60 ? 'disabled' : '') + '>Step forward &rarr;</button>' +
    '<button class="btn" data-act="end" data-screen="' + screen + '" ' + (step === 60 ? 'disabled' : '') + '>End &rarr;|</button>' +
    '<div class="progress"><div style="width:' + (step / 60) * 100 + '%"></div></div>' +
    '<span class="step-lab">step ' + step + ' / 60 &middot; leg ' + (step <= 30 ? 1 : 2) + '</span></div>';
}

function duelViewHtml(view, screen, bigIdentity) {
  const duel = view.duel, step = view.step;
  const entry = step > 0 ? duel.entries[step - 1] : null;
  let banner = '';
  if (step === 60) {
    banner = '<div class="result-banner">' + (duel.winner
      ? esc(botName(duel.winner)) + ' wins the duel ' +
        duel.totals[duel.bots[0]] + ' : ' + duel.totals[duel.bots[1]]
      : 'Draw, ' + duel.totals[duel.bots[0]] + ' : ' + duel.totals[duel.bots[1]]) +
      ' <span class="muted small">over 2 legs &times; 30 orders. Open it in Replay from seed ' +
      esc(duel.seed) + ' to relive every order.</span></div>';
  }
  return identityHtml(duel, bigIdentity) + banner +
    '<div class="stage">' + botCardHtml(duel, step, duel.bots[0]) +
    orderCardHtml(duel, step) + botCardHtml(duel, step, duel.bots[1]) + '</div>' +
    transportHtml(view, screen) +
    '<div class="why"><b>Why:</b> ' + (entry ? esc(entry.reason)
      : 'Both bots bid in secret. Step forward to reveal the sealed bids for order 1.') + '</div>' +
    stripHtml(duel, step, screen) +
    '<div class="grid2"><div class="panel"><h3>Running score, order by order</h3>' +
    sparklineHtml(duel, step) + '</div>' +
    '<div class="panel"><h3>Duel log (click a row to jump)</h3>' + logHtml(duel, step, screen) +
    '</div></div>';
}

// ------------------------------------------------------------------- arena
function renderArena() {
  const v = state.arena;
  v.duel = runDuel(v.a, v.b, v.seed);
  $('#screen-arena').innerHTML =
    '<div class="panel"><h2>Arena &mdash; live duel</h2>' +
    '<p class="sub">Pick two bots and a seed. The 30 delivery orders are played twice with seats ' +
    'swapped; capacity resets to 24 each leg, scores add up. Lowest valid bid wins, seat A wins ties.</p>' +
    '<div class="controls">' +
    '<div class="field"><label for="arena-a">Bot A (seat A in leg 1)</label>' +
    '<select id="arena-a">' + botOptions(v.a) + '</select></div>' +
    '<div class="field"><label for="arena-b">Bot B (seat A in leg 2)</label>' +
    '<select id="arena-b">' + botOptions(v.b) + '</select></div>' +
    '<div class="field"><label for="arena-seed">Seed</label>' +
    '<input type="text" id="arena-seed" value="' + esc(v.seed) + '" size="16"></div>' +
    '<button class="btn primary" id="arena-new">New duel</button>' +
    '<button class="btn" id="arena-seed-next">Another seed</button>' +
    '<button class="btn" id="arena-swap">Swap bots</button>' +
    '<button class="btn" id="arena-to-replay">Open in Replay</button>' +
    '</div></div>' + duelViewHtml(v, 'arena', false);
  $('#arena-new').onclick = () => {
    v.a = $('#arena-a').value; v.b = $('#arena-b').value;
    v.seed = $('#arena-seed').value.trim() || 'duell-07';
    v.step = 0; v.playing = true; remember(v); renderArena(); startTimer();
  };
  $('#arena-seed-next').onclick = () => {
    const i = SEED_WORDS.indexOf(v.seed);
    v.seed = SEED_WORDS[(i + 1) % SEED_WORDS.length];
    v.step = 0; v.playing = false; renderArena();
  };
  $('#arena-swap').onclick = () => { [v.a, v.b] = [v.b, v.a]; v.step = 0; renderArena(); };
  $('#arena-to-replay').onclick = () => {
    Object.assign(state.replay, { a: v.a, b: v.b, seed: v.seed, step: v.step, importedNote: '' });
    showScreen('replay');
  };
  bindDuelControls('arena');
}

function remember(v) {
  const item = { seed: v.seed, a: v.a, b: v.b };
  state.recent = [item, ...state.recent.filter((r) =>
    !(r.seed === item.seed && r.a === item.a && r.b === item.b))].slice(0, 6);
}

// ------------------------------------------------------------------ replay
function renderReplay() {
  const v = state.replay;
  if (!v.duel || !v.importedNote) v.duel = runDuel(v.a, v.b, v.seed);
  $('#screen-replay').innerHTML =
    '<div class="panel"><h2>Replay &mdash; relive a finished duel, order by order</h2>' +
    '<p class="sub">Enter a seed and the bot pair, or pick a recent duel. The engine rebuilds the ' +
    'identical log from the seed alone; step through all 60 orders and read why each one was won or lost.</p>' +
    '<div class="controls">' +
    '<div class="field"><label for="replay-a">Bot A</label><select id="replay-a">' + botOptions(v.a) + '</select></div>' +
    '<div class="field"><label for="replay-b">Bot B</label><select id="replay-b">' + botOptions(v.b) + '</select></div>' +
    '<div class="field"><label for="replay-seed">Seed</label>' +
    '<input type="text" id="replay-seed" value="' + esc(v.seed) + '" size="16"></div>' +
    '<button class="btn primary" id="replay-open">Open replay</button>' +
    '<button class="btn" id="replay-export">Export this log (JSON)</button></div>' +
    '<div class="recent"><span class="muted small" style="align-self:center">Recent duels:</span>' +
    state.recent.map((r, i) => '<button class="chip" data-recent="' + i + '">' + esc(r.seed) +
      ' &middot; ' + esc(botName(r.a)) + ' vs ' + esc(botName(r.b)) + '</button>').join('') +
    '</div>' + (v.importedNote ? '<p class="ok">' + esc(v.importedNote) + '</p>' : '') +
    '</div>' + duelViewHtml(v, 'replay', true);
  $('#replay-open').onclick = () => {
    v.a = $('#replay-a').value; v.b = $('#replay-b').value;
    v.seed = $('#replay-seed').value.trim() || 'arena-01';
    v.step = 0; v.playing = false; v.importedNote = ''; v.duel = null;
    remember(v); renderReplay();
  };
  $('#replay-export').onclick = () => downloadLog(v.duel);
  document.querySelectorAll('[data-recent]').forEach((el) => {
    el.onclick = () => {
      const r = state.recent[Number(el.dataset.recent)];
      Object.assign(v, { a: r.a, b: r.b, seed: r.seed, step: 0, playing: false, importedNote: '', duel: null });
      renderReplay();
    };
  });
  bindDuelControls('replay');
}

// ------------------------------------------------------------- leaderboard
function renderLeaderboard() {
  if (!state.leaderboard) state.leaderboard = runLeaderboard();
  const { rows, matrix, seeds, duels } = state.leaderboard;
  const body = rows.map((r, i) => '<tr><td class="rank">' + (i + 1) + '</td>' +
    '<td><span class="dot" style="background:' + botColour(r.bot) + '"></span><b>' +
    esc(botName(r.bot)) + '</b><div class="faint small">' + esc(botTagline(r.bot)) + '</div></td>' +
    '<td class="num">' + r.played + '</td><td class="num">' + r.wins + '</td>' +
    '<td class="num">' + r.draws + '</td><td class="num">' + r.losses + '</td>' +
    '<td class="num pts">' + r.points + '</td>' +
    '<td class="num">' + (r.scoreFor / r.played).toFixed(1) + '</td>' +
    '<td class="num">' + (r.scoreFor - r.scoreAgainst > 0 ? '+' : '') + (r.scoreFor - r.scoreAgainst) + '</td></tr>').join('');
  const head = BOTS.map((b) => '<th>' + esc(botName(b.id).replace(' v1', '1').replace(' v2', '2')) + '</th>').join('');
  const matrixRows = BOTS.map((rowBot) => '<tr><td><span class="dot" style="background:' +
    rowBot.colour + '"></span>' + esc(rowBot.name) + '</td>' + BOTS.map((colBot) => {
      if (rowBot.id === colBot.id) return '<td class="faint">&mdash;</td>';
      const key = BOTS.indexOf(rowBot) < BOTS.indexOf(colBot)
        ? rowBot.id + '|' + colBot.id : colBot.id + '|' + rowBot.id;
      const cell = matrix[key];
      const mine = BOTS.indexOf(rowBot) < BOTS.indexOf(colBot)
        ? cell : { wins: cell.losses, draws: cell.draws, losses: cell.wins };
      return '<td title="wins-draws-losses vs ' + esc(colBot.name) + '">' +
        mine.wins + '-' + mine.draws + '-' + mine.losses + '</td>';
    }).join('') + '</tr>').join('');
  $('#screen-leaderboard').innerHTML =
    '<div class="panel"><h2>Leaderboard &mdash; round-robin of all built-in bots</h2>' +
    '<p class="sub">Every pair meets on ' + seeds.length + ' fixed seeds in both starting seat orders ' +
    '(a duel already swaps seats at half-time, so this also cancels the seat-A tie priority): ' +
    duels + ' duels in all. League points: 3 for a win, 1 for a draw. ' +
    'Deterministic seed set: <span class="mono">' + seeds.join(', ') + '</span>.</p>' +
    '<table class="bigtable"><thead><tr><th>#</th><th>Bot</th><th class="num">Played</th>' +
    '<th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">Points</th>' +
    '<th class="num">Avg score</th><th class="num">Score diff</th></tr></thead><tbody>' +
    body + '</tbody></table></div>' +
    '<div class="panel" style="margin-top:16px"><h3>Head-to-head (wins-draws-losses, row vs column)</h3>' +
    '<table class="matrix"><thead><tr><th></th>' + head + '</tr></thead><tbody>' + matrixRows +
    '</tbody></table><p class="sub" style="margin-top:10px">Read a cell as: the row bot won that many, ' +
    'drew that many, lost that many against the column bot across the seed set.</p></div>';
}

// ----------------------------------------------------------------- compare
function renderCompare() {
  const c = state.compare;
  const result = runComparison(c.x, c.y, c.opponents);
  const sx = result.summary[c.x], sy = result.summary[c.y];
  const diff = (n) => (n > 0 ? '+' + n : String(n));
  const oppRows = result.perOpponent.map((l) => '<tr><td><span class="dot" style="background:' +
    botColour(l.opponent) + '"></span><b>' + esc(botName(l.opponent)) + '</b></td>' +
    '<td class="num">' + l.xScore + '</td><td class="num">' + l.yScore + '</td>' +
    '<td class="num"><b>' + diff(l.yScore - l.xScore) + '</b></td>' +
    '<td class="num">' + l.xWins + ' / ' + COMPARE_SEEDS.length + '</td>' +
    '<td class="num">' + l.yWins + ' / ' + COMPARE_SEEDS.length + '</td></tr>').join('');
  const changedRows = result.changed.map((ch) => '<tr><td class="mono">' + esc(ch.seed) + '</td>' +
    '<td>' + esc(botName(ch.opponent)) + '</td><td class="mono">L' + ch.leg + ' #' + ch.index + '</td>' +
    '<td class="num">' + ch.size + 'u / ' + ch.ceiling + '</td><td>' + esc(ch.detail) + '</td>' +
    '<td class="num"><b>' + diff(ch.swing) + '</b></td></tr>').join('');
  const oppSelects = c.opponents.map((opp, i) =>
    '<div class="field"><label for="cmp-opp-' + i + '">Opponent ' + (i + 1) + '</label>' +
    '<select id="cmp-opp-' + i + '">' + botOptions(opp) + '</select></div>').join('');
  $('#screen-compare').innerHTML =
    '<div class="panel"><h2>Version comparison &mdash; did the retune actually help?</h2>' +
    '<p class="sub">Both versions face the same three opponents on the same ' + COMPARE_SEEDS.length +
    ' seeds (<span class="mono">' + COMPARE_SEEDS.join(', ') + '</span>), so every difference below ' +
    'is the version change, never the draw. Default: Marge v1 vs Marge v2.</p>' +
    '<div class="controls">' +
    '<div class="field"><label for="cmp-x">Version X (before)</label><select id="cmp-x">' + botOptions(c.x) + '</select></div>' +
    '<div class="field"><label for="cmp-y">Version Y (after)</label><select id="cmp-y">' + botOptions(c.y) + '</select></div>' +
    oppSelects + '<button class="btn primary" id="cmp-run">Run comparison</button></div></div>' +
    '<div class="statgrid">' +
    '<div class="stat"><div class="k">' + esc(botName(c.x)) + ' &middot; total score</div><div class="v">' + sx.scoreFor + '</div>' +
    '<div class="muted small">' + sx.wins + 'W ' + sx.draws + 'D ' + sx.losses + 'L in ' + sx.played + ' duels</div></div>' +
    '<div class="stat"><div class="k">' + esc(botName(c.y)) + ' &middot; total score</div><div class="v">' + sy.scoreFor + '</div>' +
    '<div class="muted small">' + sy.wins + 'W ' + sy.draws + 'D ' + sy.losses + 'L in ' + sy.played + ' duels</div></div>' +
    '<div class="stat"><div class="k">Score difference (Y &minus; X)</div><div class="v" style="color:' +
    (sy.scoreFor >= sx.scoreFor ? 'var(--good)' : 'var(--bad)') + '">' + diff(sy.scoreFor - sx.scoreFor) + '</div>' +
    '<div class="muted small">win difference ' + diff(sy.wins - sx.wins) + ' duels</div></div>' +
    '<div class="stat"><div class="k">Orders that changed</div><div class="v">' + result.changed.length + '</div>' +
    '<div class="muted small">of ' + (c.opponents.length * COMPARE_SEEDS.length * 60) + ' orders compared</div></div></div>' +
    '<div class="panel"><h3>Per opponent (same seeds for both versions)</h3>' +
    '<table><thead><tr><th>Opponent</th><th class="num">' + esc(botName(c.x)) + ' score</th>' +
    '<th class="num">' + esc(botName(c.y)) + ' score</th><th class="num">Difference</th>' +
    '<th class="num">' + esc(botName(c.x)) + ' duel wins</th><th class="num">' + esc(botName(c.y)) +
    ' duel wins</th></tr></thead><tbody>' + oppRows + '</tbody></table></div>' +
    '<div class="panel" style="margin-top:16px"><h3>Orders where the result changed</h3>' +
    '<p class="sub">Winner and/or points differ between the two versions. Swing is the net point ' +
    'movement for the version bot on that order.</p><div class="logwrap" style="max-height:420px">' +
    '<table><thead><tr><th>Seed</th><th>Opponent</th><th>Order</th><th class="num">Size / ceiling</th>' +
    '<th>What changed</th><th class="num">Swing</th></tr></thead><tbody>' + changedRows +
    '</tbody></table></div></div>';
  $('#cmp-run').onclick = () => {
    c.x = $('#cmp-x').value; c.y = $('#cmp-y').value;
    c.opponents = [0, 1, 2].map((i) => $('#cmp-opp-' + i).value);
    renderCompare();
  };
}

// --------------------------------------------------------------- developer
const BOT_EXAMPLE = [
  '<span class="cm">// A bot is one function: visible state in, integer bid or null out.</span>',
  'export const myBot = {',
  "  id: 'my-bot',",
  "  name: 'My Bot',",
  "  tagline: 'Shades the ceiling by a fifth.',",
  "  colour: '#4dd0a6',",
  '  bid(state) {',
  '    const { size, ceiling } = state.order;',
  '    if (state.capacityLeft &lt; size) return null;   <span class="cm">// cannot carry it</span>',
  '    if (ceiling &lt;= state.cost) return null;      <span class="cm">// no profit possible</span>',
  '    const margin = Math.round((ceiling - state.cost) * 0.2);',
  '    return Math.min(ceiling, state.cost + Math.max(1, margin));',
  '  },',
  '};',
  '',
  '<span class="cm">// Then register it in game/src/bots.js:</span>',
  '<span class="cm">//   registerBot(myBot);</span>',
  '<span class="cm">// It appears in Arena, Replay, Leaderboard and Version comparison.</span>',
].join('\n');

function renderDeveloper() {
  const duel = state.arena.duel || runDuel(state.arena.a, state.arena.b, state.arena.seed);
  $('#screen-developer').innerHTML =
    '<div class="cols"><div class="panel"><h2>Developer &mdash; write a bot</h2>' +
    '<p class="sub">A bot is a JavaScript object with a <span class="mono">bid(state)</span> function. ' +
    'It returns one integer bid, or <span class="mono">null</span> to pass. Bids are sealed: both bots ' +
    'decide from the same public state, then the lowest valid bid wins.</p>' +
    '<h3>What a bot may see (and nothing more)</h3><ul class="tight">' +
    '<li><span class="mono">state.order</span> &mdash; { index 1..30, size 1..5, ceiling 8..28 }</li>' +
    '<li><span class="mono">state.cost</span> &mdash; 3 &times; size; a valid bid is above this</li>' +
    '<li><span class="mono">state.capacityLeft</span> &mdash; its <b>own</b> remaining capacity this leg</li>' +
    '<li><span class="mono">state.ordersLeft</span> &mdash; orders left in this leg, including this one</li>' +
    '<li><span class="mono">state.leg</span> (1 or 2) and <span class="mono">state.seat</span> ' +
    '(&#39;A&#39; wins ties; seats swap in leg 2)</li>' +
    '<li><span class="mono">state.history</span> &mdash; public past orders of this leg: sizes, ' +
    'ceilings, both revealed bids, winner, points</li>' +
    '<li><span class="mono">state.rng()</span> &mdash; deterministic [0,1), seeded from duel seed + ' +
    'leg + order + bot id. Use this, never the built-in random, or your duels stop replaying.</li></ul>' +
    '<p class="sub">A bot never sees the opponent&#39;s hidden bid or remaining capacity. ' +
    'Invalid bids (not above cost, above ceiling, or beyond capacity) simply cannot win.</p>' +
    '<h3>Code example</h3><pre class="code">' + BOT_EXAMPLE + '</pre>' +
    '<h3>How to add a bot</h3><ul class="tight">' +
    '<li>Add the object to <span class="mono">game/src/bots.js</span> and call ' +
    '<span class="mono">registerBot(myBot)</span>, or push it into the <span class="mono">BOTS</span> list.</li>' +
    '<li>Reload: it is selectable in the Arena and Replay, joins the round-robin Leaderboard, ' +
    'and can be picked on either side of Version comparison.</li>' +
    '<li>Test it the honest way: same opponents, same seeds, before vs after.</li></ul></div>' +
    '<div><div class="panel"><h3>Duel-log export</h3>' +
    '<p class="sub">The full log of the current Arena duel (seed <span class="mono">' + esc(duel.seed) +
    '</span>, hash <span class="mono">#' + shortHash(duel.hash) + '</span>): seed, bots, orders, ' +
    'all 60 entries, totals and hash, as JSON.</p>' +
    '<div class="controls"><button class="btn primary" id="dev-download">Download duel log JSON</button>' +
    '<button class="btn" id="dev-copy">Copy to clipboard</button></div>' +
    '<p class="small muted" id="dev-export-note"></p>' +
    '<textarea id="dev-export-text" readonly aria-label="Exported duel log JSON">' +
    esc(exportDuelLogJson(duel)) + '</textarea></div>' +
    '<div class="panel" style="margin-top:16px"><h3>Duel-log import</h3>' +
    '<p class="sub">Paste a duel log or choose its file. BotArena recomputes the hash, ' +
    'verifies it, and re-renders the imported duel in Replay.</p>' +
    '<textarea id="dev-import-text" placeholder="Paste a botarena-duel-log/v1 JSON document here" ' +
    'aria-label="Import duel log JSON"></textarea>' +
    '<div class="controls" style="margin-top:10px">' +
    '<button class="btn primary" id="dev-import">Import &amp; verify hash</button>' +
    '<div class="field"><label for="dev-import-file">Or choose a file</label>' +
    '<input type="file" id="dev-import-file" accept=".json,application/json"></div></div>' +
    '<p class="small" id="dev-import-note"></p></div>' +
    '<div class="panel" style="margin-top:16px"><h3>Determinism, in one paragraph</h3>' +
    '<p class="sub">Orders derive from the seed (xmur3 + mulberry32). Each bot&#39;s rng derives from ' +
    'seed + leg + order index + bot id. No clock, no the built-in random, no network. The log hash is a ' +
    'synchronous FNV-1a over the canonical log, shown on Arena and Replay, and verified on import.</p>' +
    '</div></div></div>';
  $('#dev-download').onclick = () => downloadLog(duel);
  $('#dev-copy').onclick = async () => {
    const text = $('#dev-export-text');
    text.select();
    try {
      await navigator.clipboard.writeText(text.value);
      $('#dev-export-note').textContent = 'Copied. Paste it into Import to verify the round trip.';
    } catch (err) {
      document.execCommand('copy');
      $('#dev-export-note').textContent = 'Selected and copied.';
    }
  };
  const doImport = (text) => {
    const note = $('#dev-import-note');
    try {
      const { duel: imported, hashOk, recomputed } = importDuelLogJson(text);
      if (!hashOk) {
        note.innerHTML = '<span class="err">Hash mismatch:</span> log claims #' +
          esc(shortHash(imported.hash || '')) + ', recomputed #' + shortHash(recomputed) +
          '. The log was edited after export; not loaded.';
        return;
      }
      const rerun = BOT_BY_ID[imported.bots[0]] && BOT_BY_ID[imported.bots[1]]
        ? runDuel(imported.bots[0], imported.bots[1], imported.seed) : null;
      const reproduces = rerun && duelLogHash(rerun) === imported.hash;
      Object.assign(state.replay, {
        a: imported.bots[0], b: imported.bots[1], seed: imported.seed,
        step: 60, playing: false, duel: imported,
        importedNote: 'Imported duel log verified: hash #' + shortHash(imported.hash) + ' matches' +
          (reproduces ? ', and re-running seed + bots reproduces it exactly.' : '.'),
      });
      note.innerHTML = '<span class="ok">Hash verified.</span> Opening the imported duel in Replay.';
      showScreen('replay');
    } catch (err) {
      note.innerHTML = '<span class="err">Import failed:</span> ' + esc(err.message);
    }
  };
  $('#dev-import').onclick = () => doImport($('#dev-import-text').value);
  $('#dev-import-file').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (file) doImport(await file.text());
  };
}

function downloadLog(duel) {
  const blob = new Blob([exportDuelLogJson(duel)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'botarena-' + duel.seed + '-' + duel.bots.join('-vs-') + '.json';
  a.click();
  URL.revokeObjectURL(url);
}

// ------------------------------------------------------------- interaction
function bindDuelControls(screen) {
  const root = $('#screen-' + screen);
  root.querySelectorAll('[data-act]').forEach((el) => {
    el.onclick = () => act(screen, el.dataset.act);
  });
  root.querySelectorAll('[data-jump]').forEach((el) => {
    el.onclick = () => {
      const v = state[screen];
      v.step = Number(el.dataset.jump);
      v.playing = false;
      renderScreen(screen);
    };
  });
}

function act(screen, action) {
  const v = state[screen];
  if (action === 'start') { v.step = 0; v.playing = false; }
  if (action === 'back') { v.step = Math.max(0, v.step - 1); v.playing = false; }
  if (action === 'fwd') { v.step = Math.min(60, v.step + 1); v.playing = false; }
  if (action === 'end') { v.step = 60; v.playing = false; }
  if (action === 'play') {
    if (v.step >= 60) v.step = 0;
    v.playing = !v.playing;
  }
  renderScreen(screen);
  startTimer();
}

function startTimer() {
  clearInterval(state.timer);
  state.timer = setInterval(() => {
    const v = state[state.screen];
    if (!v || !v.playing) return;
    if (v.step >= 60) { v.playing = false; renderScreen(state.screen); return; }
    v.step += 1;
    if (v.step >= 60) v.playing = false;
    renderScreen(state.screen);
  }, 750);
}

function renderScreen(screen) {
  if (screen === 'arena') renderArena();
  else if (screen === 'replay') renderReplay();
  else if (screen === 'leaderboard') renderLeaderboard();
  else if (screen === 'compare') renderCompare();
  else if (screen === 'developer') renderDeveloper();
}

function showScreen(screen) {
  state.screen = screen;
  document.querySelectorAll('.tab').forEach((t) =>
    t.classList.toggle('active', t.dataset.screen === screen));
  document.querySelectorAll('.screen').forEach((s) =>
    s.classList.toggle('hidden', s.id !== 'screen-' + screen));
  renderScreen(screen);
  startTimer();
}

document.querySelectorAll('.tab').forEach((t) => {
  t.onclick = () => showScreen(t.dataset.screen);
});

document.addEventListener('keydown', (ev) => {
  if (state.screen !== 'arena' && state.screen !== 'replay') return;
  const tag = (ev.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  if (ev.code === 'Space') { ev.preventDefault(); act(state.screen, 'play'); }
  else if (ev.key === 'ArrowRight') act(state.screen, 'fwd');
  else if (ev.key === 'ArrowLeft') act(state.screen, 'back');
  else if (ev.key === 'Home') act(state.screen, 'start');
  else if (ev.key === 'End') act(state.screen, 'end');
});

if (!['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(state.screen)) {
  state.screen = 'arena';
}
showScreen(state.screen);
