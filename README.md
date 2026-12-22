# BotArena — a replayable duel arena for autonomous bots
[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/riniprinces/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b-entry/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/riniprinces/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b-entry/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a developer tool for autonomous bot strategies. Watch a duel
live, replay a loss move by move, and compare two versions of your own bot
on identical tasks. First discipline: **sealed-bid delivery orders**.

## How to open

Open `game/index.html` in desktop Chrome (or serve `game/` with any static
file server). No build step, no network requests, no external fonts or
scripts. Everything runs from the plain files in `game/`.

Optional deep links, handy for screenshots and sharing a duel state:
`#screen=arena&a=sprint&b=marge-v2&seed=duell-07&step=11`,
`#screen=replay&a=taktik&b=snip&seed=arena-01&step=38`,
`#screen=leaderboard`, `#screen=compare`, `#screen=developer`.

## The rules, exactly

- A duel is one sequence of **30 delivery orders**, played **twice** (two
  legs) with the bots' **seats swapped**. Capacity resets each leg; scores
  accumulate across both legs. Higher total wins; equal totals draw.
- Each order needs **1–5 capacity units** and pays at most **8–28 points**
  (its price ceiling).
- Each bot starts a leg with **24 capacity units**. On every order both
  bots see the order size, the price ceiling and their **own** remaining
  capacity, then submit one hidden integer bid, or pass.
- A bid is valid only **above the bot's cost** (3 points per capacity
  unit), **not above the ceiling**, and only with enough capacity left.
- **Lowest valid bid wins.** On equal bids, **seat A wins the tie** — and
  because the seats swap in leg 2, each bot holds seat A for one leg, so
  the fixed seat priority balances out over the duel.
- The winner spends the capacity and earns **its own bid minus its cost**.
- An order with no valid bid goes to nobody.

## Built-in bots

Seven deterministic bots: **Sprint** (bids low to win volume), **Marge v1**
(bids for margin), **Marge v2** (retuned: profit density + capacity
pressure), **Taktik** (adapts to capacity, orders left and the rival's past
bids), **Zufall-fix** (seeded pseudo-random), **Snip** (waits for high
ceilings, then strikes), **Haushalt** (budgets capacity across the leg).

## The five screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play order by
   order with both bids, bid bars, capacity pips, winner, running score
   and a score sparkline. Play, pause, step forward/back (Space and arrow
   keys work too). Seed and duel-log hash are shown large.
2. **Replay** — open any finished duel from its seed (enter seed + bot
   pair, or pick a recent duel) and step through all 60 orders. Every
   order says why it was won or lost, e.g. “Marge v2 bid 13 … Sprint bid
   11”, “passed: only 2 capacity left, order needs 4”, “tie at 12 — seat
   priority”. Seed and log hash stay visible.
3. **Leaderboard** — round-robin of all built-in bots: every pair on six
   fixed seeds (`arena-01` … `arena-06`) in both starting seat orders,
   252 duels, with wins/draws/losses, league points (3 win / 1 draw),
   average score, score difference and a head-to-head matrix.
4. **Version comparison** — run version X and version Y (default Marge v1
   vs Marge v2, both selectable) against the same three opponents on the
   same eight seeds; see score and win differences per opponent and the
   full list of orders where the result changed.
5. **Developer** — the bot interface documented with a code example, how
   to add a bot, and JSON export/import of a full duel log (download,
   copy, paste or file import; the hash is verified and the imported duel
   re-renders in Replay).

## Determinism and the log hash

Same seed + same two bots = exactly the same duel log, byte for byte.
Orders derive from the seed (xmur3 + mulberry32); each bot's `state.rng()`
derives from seed + leg + order index + bot id. No `Math.random`, no
clock, no network. The short hash shown on Arena and Replay is a
synchronous FNV-1a over the canonical log (seed, bots, orders, all 60
bids, totals).

## Bot interface

A bot is a JavaScript object `{ id, name, tagline, colour, bid(state) }`.
`bid` returns an integer bid or `null` to pass. The visible state is
exactly: `order {index, size, ceiling}`, `cost`, `capacityLeft` (own
capacity only), `ordersLeft`, `leg`, `seat`, public `history` of past
orders this leg, and the deterministic `rng()`. A bot never sees the
opponent's hidden bid or remaining capacity.

```js
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  tagline: 'Shades the ceiling by a fifth.',
  colour: '#4dd0a6',
  bid(state) {
    const { size, ceiling } = state.order;
    if (state.capacityLeft < size) return null;   // cannot carry it
    if (ceiling <= state.cost) return null;       // no profit possible
    const margin = Math.round((ceiling - state.cost) * 0.2);
    return Math.min(ceiling, state.cost + Math.max(1, margin));
  },
};
```

To add a bot, put the object in `game/src/bots.js` and call
`registerBot(myBot)` (or add it to the `BOTS` list). It then appears in
the Arena, Replay, Leaderboard and Version comparison automatically.

## JSON export / import

The Developer screen exports the current duel as a
`botarena-duel-log/v1` JSON document (seed, bots, orders, all 60 entries,
totals, hash) by download or copy. Import accepts a pasted document or a
file, recomputes and verifies the hash, checks that re-running the seed
and bots reproduces it, and opens the duel in Replay. A tampered log
fails verification and is not loaded.

## Screenshots

- `screenshots/1-arena.jpg` — live duel in progress (seed + hash visible)
- `screenshots/2-replay.jpg` — replay stepped into leg 2 (seed + hash visible)
- `screenshots/3-leaderboard.jpg` — round-robin leaderboard
- `screenshots/4-compare.jpg` — Marge v1 vs Marge v2 version comparison

## Layout

- `game/index.html`, `game/style.css` — page shell and theme
- `game/src/engine.js` — duel engine, determinism, hash, leaderboard,
  comparison, log export/import
- `game/src/bots.js` — bot interface and the seven built-in bots
- `game/src/ui.js` — the five screens, all driven by the real engine
- `main.ts` — Node 22 entry program: mirrors `game/` and `screenshots/`
  to the output directory and writes `dossier.json` via
  `vendor/makefun-game.ts`

## License

MIT — see `LICENSE`.
