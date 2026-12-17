// Pokemon Splendor rule engine. Pure functions over a plain-JSON state.
// applyAction never mutates its input: it returns a new state (cheap lookahead for AI).

import {
  COLORS, MASTER, TOKEN_KEYS, MASTER_TOTAL, TOKENS_PER_COLOR, MAX_TOKENS, MAX_HAND,
  WIN_POINTS, TIER_KEYS, RESERVABLE_TIER_KEYS, TABLE_SLOTS, SPECIAL_TIER_KEYS, PHASES,
  RULE_CHOICES, ITEMS, ITEM_WEIGHT, ITEMS_PER_PLAYER, ITEM_TARGETED, COUPON_DISCOUNT,
} from './constants.js?v=1797551995';
import { nextInt, shuffle } from './rng.js?v=1797551995';

const ok = (state, events) => ({ ok: true, state, events });
const fail = (error) => ({ ok: false, error });

const zeroTokens = () => Object.fromEntries(TOKEN_KEYS.map((k) => [k, 0]));
const sumValues = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
const isCount = (n) => Number.isInteger(n) && n >= 0;

// ---------- queries ----------

export function tokenCount(player) {
  return sumValues(player.tokens);
}

export function bonusList(card) {
  return Array.isArray(card.bonus) ? card.bonus : [card.bonus];
}

export function getBonuses(player) {
  const bonuses = Object.fromEntries(COLORS.map((c) => [c, 0]));
  for (const card of player.tableau) {
    for (const b of bonusList(card)) bonuses[b] += 1;
  }
  // Official rule: tucked (evolved-from) cards' bonuses still count for discounts.
  for (const card of player.evolved || []) {
    for (const b of bonusList(card)) bonuses[b] += 1;
  }
  return bonuses;
}

export function getPoints(player) {
  return player.tableau.reduce((sum, card) => sum + card.points, 0);
}

export function isSpecial(card) {
  return SPECIAL_TIER_KEYS.includes(String(card.tier));
}

export function getCurrentPlayer(state) {
  return state.players[state.current];
}

function findOnTable(state, cardId) {
  for (const key of TIER_KEYS) {
    const idx = state.table[key].findIndex((c) => c && c.id === cardId);
    if (idx >= 0) return { key, idx, card: state.table[key][idx] };
  }
  return null;
}

// Returns payment ({color: n, ..., master: m}) or null when unaffordable.
export function computePayment(player, card) {
  const bonuses = getBonuses(player);
  const payment = zeroTokens();
  let deficit = 0;
  const needs = couponNeeds(player, card, bonuses);
  for (const c of COLORS) {
    const need = needs[c];
    const pay = Math.min(need, player.tokens[c]);
    payment[c] = pay;
    deficit += need - pay;
  }
  payment[MASTER] = deficit + requiredExtraMasters(card);
  return payment[MASTER] <= player.tokens[MASTER] ? payment : null;
}

// Per-color cost after bonuses and an active coupon (item mode). The coupon first
// covers colors the player is short of, then trims the rest in color order.
function couponNeeds(player, card, bonuses) {
  const needs = {};
  for (const c of COLORS) needs[c] = Math.max(0, (card.cost[c] || 0) - bonuses[c]);
  let d = (player.fx && player.fx.coupon) || 0;
  for (const c of COLORS) {
    if (d <= 0) break;
    const cut = Math.min(d, Math.max(0, needs[c] - player.tokens[c]));
    needs[c] -= cut; d -= cut;
  }
  for (const c of COLORS) {
    if (d <= 0) break;
    const cut = Math.min(d, needs[c]);
    needs[c] -= cut; d -= cut;
  }
  return needs;
}

function requiredExtraMasters(card) {
  if (!isSpecial(card)) return 0;
  return RULE_CHOICES.specialMasterIsExtra ? RULE_CHOICES.specialMasterCount : 0;
}

// Validates an explicit payment. Returns error code or null.
function validatePayment(player, card, payment) {
  if (!payment || typeof payment !== 'object') return 'bad_payment';
  const bonuses = getBonuses(player);
  let deficit = 0;
  for (const k of Object.keys(payment)) {
    if (!TOKEN_KEYS.includes(k)) return 'bad_payment';
  }
  for (const k of TOKEN_KEYS) {
    const v = payment[k] ?? 0;
    if (!isCount(v) || v > player.tokens[k]) return 'bad_payment';
  }
  for (const c of COLORS) {
    const need = Math.max(0, (card.cost[c] || 0) - bonuses[c]);
    const pay = payment[c] ?? 0;
    if (pay > need) return 'overpay';
    deficit += need - pay;
  }
  const masters = payment[MASTER] ?? 0;
  const expected = deficit + requiredExtraMasters(card);
  if (isSpecial(card) && masters < RULE_CHOICES.specialMasterCount) return 'master_required';
  if (masters !== expected) return 'bad_payment';
  return null;
}

export function evolveOptions(state, player) {
  const bonuses = getBonuses(player);
  const options = [];
  for (const card of player.tableau) {
    if (!card.evolvesTo || !card.evolveReq) continue;
    // Rare candy (item mode): the next evolution ignores the bonus requirement.
    const candy = !!(player.fx && player.fx.candy);
    if (!candy && !Object.entries(card.evolveReq).every(([c, n]) => bonuses[c] >= n)) continue;
    if (player.hand.some((c) => c.id === card.evolvesTo)) {
      options.push({ cardId: card.id, nextId: card.evolvesTo, from: 'hand' });
    } else if (findOnTable(state, card.evolvesTo)) {
      options.push({ cardId: card.id, nextId: card.evolvesTo, from: 'table' });
    }
  }
  return options;
}

export function getRanking(state) {
  const rows = state.players.map((p, i) => ({
    player: i,
    points: getPoints(p),
    evolutions: p.evolved.length,
    pokemon: p.tableau.length,
  }));
  rows.sort((a, b) => b.points - a.points || b.evolutions - a.evolutions || a.pokemon - b.pokemon || a.player - b.player);
  let rank = 0;
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    const tied = prev && prev.points === row.points && prev.evolutions === row.evolutions && prev.pokemon === row.pokemon;
    if (!tied) rank = i + 1;
    row.rank = rank;
  });
  return rows;
}

// ---------- setup ----------

// players: [{ name, isAI?, tileId? }], cards: full card list (see design doc 2.1).
export function createGame({ cards, players, seed = 1, items = false }) {
  const n = players.length;
  if (n < 2 || n > 4) throw new Error('players must be 2-4');
  if (new Set(cards.map((c) => c.id)).size !== cards.length) throw new Error('duplicate card id');

  const state = {
    rng: seed >>> 0,
    config: { playerCount: n, tokensPerColor: TOKENS_PER_COLOR[n], masterTotal: MASTER_TOTAL },
    players: players.map((p, i) => ({
      id: i,
      name: p.name,
      isAI: !!p.isAI,
      tileId: p.tileId ?? i,
      tokens: zeroTokens(),
      hand: [],
      tableau: [],
      evolved: [],
    })),
    supply: zeroTokens(),
    decks: {},
    table: {},
    startPlayer: 0,
    current: 0,
    turn: 0,
    phase: PHASES.ACTION,
    endTriggeredBy: null,
    passStreak: 0,
    stalled: false,
    ranking: null,
  };

  for (const c of COLORS) state.supply[c] = state.config.tokensPerColor;
  state.supply[MASTER] = MASTER_TOTAL;

  for (const key of TIER_KEYS) {
    const deck = cards.filter((c) => String(c.tier) === key).map((c) => structuredClone(c));
    shuffle(state, deck);
    state.decks[key] = deck;
    state.table[key] = Array.from({ length: TABLE_SLOTS[key] }, () => deck.shift() ?? null);
  }

  state.startPlayer = nextInt(state, n);
  state.current = state.startPlayer;
  if (items) dealItems(state);
  return state;
}

// Item mode: each player gets ITEMS_PER_PLAYER different random items (weighted).
function dealItems(state) {
  state.itemMode = true;
  state.itemTurn = -1; // turn number in which the current player already used an item
  for (const p of state.players) {
    const pool = ITEMS.flatMap((k) => Array.from({ length: ITEM_WEIGHT[k] }, () => k));
    p.items = [];
    p.fx = {};
    while (p.items.length < ITEMS_PER_PLAYER) {
      const k = pool[nextInt(state, pool.length)];
      if (!p.items.includes(k)) p.items.push(k);
    }
  }
}

/** Can the current player use an item right now (item mode, action phase, none used this turn)? */
export function canUseItem(state) {
  return !!state.itemMode && state.phase === PHASES.ACTION && state.itemTurn !== state.turn
    && (getCurrentPlayer(state).items || []).length > 0;
}

// ---------- legal actions ----------

function combinations(arr, size) {
  if (size === 0) return [[]];
  const out = [];
  arr.forEach((v, i) => {
    for (const rest of combinations(arr.slice(i + 1), size - 1)) out.push([v, ...rest]);
  });
  return out;
}

function takeBallSizes(availableKinds) {
  if (availableKinds >= 3) return [3];
  return Array.from({ length: availableKinds }, (_, i) => i + 1); // 1..kinds (kinds <= 2)
}

// Discard is not enumerated (combinatorial): the hint carries the required count and
// the caller supplies a token map that the engine validates.
export function legalActions(state) {
  const player = getCurrentPlayer(state);
  if (state.phase === PHASES.FINISHED) return [];
  if (state.phase === PHASES.DISCARD) {
    return [{ type: 'discard', count: tokenCount(player) - MAX_TOKENS }];
  }
  if (state.phase === PHASES.EVOLVE) {
    return [
      ...evolveOptions(state, player).map((o) => ({ type: 'evolve', cardId: o.cardId })),
      { type: 'skipEvolve' },
    ];
  }

  const actions = [];
  const available = COLORS.filter((c) => state.supply[c] > 0);
  for (const size of takeBallSizes(available.length)) {
    for (const colors of combinations(available, size)) actions.push({ type: 'takeBalls', colors });
  }
  for (const c of COLORS) {
    if (state.supply[c] >= 4) actions.push({ type: 'takeTwo', color: c });
  }
  if (player.hand.length < MAX_HAND) {
    for (const key of RESERVABLE_TIER_KEYS) {
      for (const card of state.table[key]) {
        if (card) actions.push({ type: 'reserve', tier: Number(key), source: 'table', cardId: card.id });
      }
      if (state.decks[key].length > 0) actions.push({ type: 'reserve', tier: Number(key), source: 'deck' });
    }
  }
  const buyable = [...player.hand, ...TIER_KEYS.flatMap((k) => state.table[k].filter(Boolean))];
  for (const card of buyable) {
    const payment = computePayment(player, card);
    if (payment) actions.push({ type: 'buy', cardId: card.id, payment });
  }
  if (actions.length === 0) actions.push({ type: 'pass' });
  return actions;
}

// ---------- apply ----------

export function applyAction(state, action) {
  if (state.phase === PHASES.FINISHED) return fail('game_over');
  if (!action || typeof action.type !== 'string') return fail('bad_action');

  const s = structuredClone(state);
  const events = [];
  const player = getCurrentPlayer(s);
  const phaseOf = {
    takeBalls: PHASES.ACTION, takeTwo: PHASES.ACTION, reserve: PHASES.ACTION,
    buy: PHASES.ACTION, pass: PHASES.ACTION, item: PHASES.ACTION,
    discard: PHASES.DISCARD,
    evolve: PHASES.EVOLVE, skipEvolve: PHASES.EVOLVE,
  };
  // timeout is phase-agnostic: doTimeout resolves it per current phase.
  if (action.type !== 'timeout') {
    if (!(action.type in phaseOf)) return fail('unknown_action');
    if (phaseOf[action.type] !== s.phase) return fail('wrong_phase');
  }

  let error = null;
  switch (action.type) {
    case 'takeBalls': error = doTakeBalls(s, player, action, events); break;
    case 'takeTwo': error = doTakeTwo(s, player, action, events); break;
    case 'reserve': error = doReserve(s, player, action, events); break;
    case 'buy': error = doBuy(s, player, action, events); break;
    case 'pass': error = doPass(state, s, events); break;
    case 'item': error = doItem(s, player, action, events); break;
    case 'timeout': error = doTimeout(s, events); break;
    case 'discard': error = doDiscard(s, player, action, events); break;
    case 'evolve': error = doEvolve(s, player, action, events); break;
    case 'skipEvolve': events.push({ type: 'skipEvolve', player: s.current }); endTurn(s, events); break;
  }
  return error ? fail(error) : ok(s, events);
}

function doTakeBalls(s, player, { colors }, events) {
  if (!Array.isArray(colors) || colors.length === 0) return 'bad_colors';
  if (new Set(colors).size !== colors.length) return 'duplicate_color';
  if (colors.some((c) => !COLORS.includes(c))) return 'bad_colors';
  if (colors.some((c) => s.supply[c] < 1)) return 'supply_empty';
  const kinds = COLORS.filter((c) => s.supply[c] > 0).length;
  if (!takeBallSizes(kinds).includes(colors.length)) return 'bad_ball_count';
  for (const c of colors) {
    s.supply[c] -= 1;
    player.tokens[c] += 1;
  }
  s.passStreak = 0;
  events.push({ type: 'takeBalls', player: s.current, colors: [...colors] });
  afterAction(s, events);
  return null;
}

function doTakeTwo(s, player, { color }, events) {
  if (!COLORS.includes(color)) return 'bad_colors';
  if (s.supply[color] < 4) return 'supply_too_low';
  s.supply[color] -= 2;
  player.tokens[color] += 2;
  s.passStreak = 0;
  events.push({ type: 'takeTwo', player: s.current, color });
  afterAction(s, events);
  return null;
}

// Removes the card at table[key][idx] and refills the slot from the deck (null if empty).
function takeFromTable(s, key, idx) {
  const card = s.table[key][idx];
  s.table[key][idx] = s.decks[key].shift() ?? null;
  return card;
}

function doReserve(s, player, { source, tier, cardId }, events) {
  if (player.hand.length >= MAX_HAND) return 'hand_full';
  let card;
  if (source === 'deck') {
    const key = String(tier);
    if (!RESERVABLE_TIER_KEYS.includes(key)) return 'cannot_reserve';
    if (s.decks[key].length === 0) return 'deck_empty';
    card = s.decks[key].shift();
  } else if (source === 'table') {
    const found = findOnTable(s, cardId);
    if (!found) return 'card_not_found';
    if (!RESERVABLE_TIER_KEYS.includes(found.key)) return 'cannot_reserve';
    card = takeFromTable(s, found.key, found.idx);
  } else {
    return 'bad_source';
  }
  player.hand.push(card);
  let gotMaster = false;
  if (s.supply[MASTER] > 0) {
    s.supply[MASTER] -= 1;
    player.tokens[MASTER] += 1;
    gotMaster = true;
  }
  s.passStreak = 0;
  events.push({ type: 'reserve', player: s.current, cardId: card.id, source, gotMaster });
  afterAction(s, events);
  return null;
}

function doBuy(s, player, { cardId, payment }, events) {
  let card;
  let handIdx = player.hand.findIndex((c) => c.id === cardId);
  let found = null;
  if (handIdx >= 0) {
    card = player.hand[handIdx];
  } else {
    found = findOnTable(s, cardId);
    if (!found) return 'card_not_found';
    card = found.card;
  }
  let pay = payment;
  const coupon = !!(player.fx && player.fx.coupon);
  if (pay === undefined || coupon) { // with a coupon the engine always works out the price
    pay = computePayment(player, card);
    if (!pay) return 'cannot_afford';
  } else {
    const err = validatePayment(player, card, pay);
    if (err) return err;
  }
  for (const k of TOKEN_KEYS) {
    const v = pay[k] ?? 0;
    player.tokens[k] -= v;
    s.supply[k] += v;
  }
  if (handIdx >= 0) player.hand.splice(handIdx, 1);
  else takeFromTable(s, found.key, found.idx);
  player.tableau.push(card);
  if (coupon) delete player.fx.coupon;
  s.passStreak = 0;
  events.push({ type: 'buy', player: s.current, cardId: card.id, payment: { ...pay } });
  afterAction(s, events);
  return null;
}

// A pass is only legal when no other action exists. `before` is the unmodified state.
function doPass(before, s, events) {
  const legal = legalActions(before);
  if (!(legal.length === 1 && legal[0].type === 'pass')) return 'pass_not_allowed';
  s.passStreak += 1;
  events.push({ type: 'pass', player: s.current });
  endTurn(s, events);
  if (s.passStreak >= s.config.playerCount && s.phase !== PHASES.FINISHED) {
    s.stalled = true; // a full round of passes: nobody can ever act again
    finishGame(s, events);
  }
  return null;
}

// Timeout: force-end the turn when the multiplayer turn timer expires.
// Penalty: the timed-out player loses the current decision, nothing more.
// - ACTION: the turn just passes — no balls picked, no card bought, no reserve.
// - DISCARD: excess tokens are auto-discarded at random (state rng, so every
//   client agrees), then the turn proceeds to evolve/end.
// - EVOLVE: evolution is skipped, the turn passes.
function doTimeout(s, events) {
  const player = getCurrentPlayer(s);
  events.push({ type: 'timeout', player: s.current });
  if (s.phase === PHASES.DISCARD) {
    const need = tokenCount(player) - MAX_TOKENS;
    if (need > 0) {
      const pool = [];
      for (const k of TOKEN_KEYS) for (let i = 0; i < player.tokens[k]; i++) pool.push(k);
      shuffle(s, pool);
      const tokens = {};
      for (let i = 0; i < need; i++) {
        const k = pool[i];
        tokens[k] = (tokens[k] || 0) + 1;
      }
      for (const k of TOKEN_KEYS) {
        const v = tokens[k] ?? 0;
        player.tokens[k] -= v;
        s.supply[k] += v;
      }
      events.push({ type: 'discard', player: s.current, tokens });
    }
    toEvolvePhase(s, events);
  } else {
    // Item mode: stolen/bonus balls can leave a player over the limit without an
    // action; trim at random so a timeout never ends a turn above MAX_TOKENS.
    const over = tokenCount(player) - MAX_TOKENS;
    if (over > 0) {
      const pool = [];
      for (const k of TOKEN_KEYS) for (let i = 0; i < player.tokens[k]; i++) pool.push(k);
      shuffle(s, pool);
      const tokens = {};
      for (let i = 0; i < over; i++) { tokens[pool[i]] = (tokens[pool[i]] || 0) + 1; player.tokens[pool[i]] -= 1; s.supply[pool[i]] += 1; }
      events.push({ type: 'discard', player: s.current, tokens });
    }
    endTurn(s, events);
  }
  return null;
}

// ---------- items (item mode) ----------

// { type: 'item', item, target?, color?, tier?, cardId? }. Using an item does not end
// the turn; the player still takes a normal action afterwards.
function doItem(s, player, a, events) {
  if (!s.itemMode) return 'items_off';
  if (s.itemTurn === s.turn) return 'item_used';
  const idx = (player.items || []).indexOf(a.item);
  if (idx < 0 || !ITEMS.includes(a.item)) return 'no_item';
  const ev = { type: 'item', player: s.current, item: a.item };
  let target = null;
  if (ITEM_TARGETED.includes(a.item)) {
    if (!Number.isInteger(a.target) || a.target === s.current || !s.players[a.target]) return 'bad_target';
    target = s.players[a.target];
    ev.target = a.target;
  }
  // Validate first (nothing is spent on an invalid use).
  switch (a.item) {
    case 'thief':
      if (!COLORS.includes(a.color) || target.tokens[a.color] < 1) return 'bad_item_choice';
      break;
    case 'snatch':
      if (player.hand.length >= MAX_HAND) return 'hand_full';
      if (!target.hand.some((c) => c.id === a.cardId)) return 'bad_item_choice';
      break;
    case 'gust':
      if (!RESERVABLE_TIER_KEYS.includes(String(a.tier))) return 'bad_item_choice';
      break;
    case 'coin':
      if (!COLORS.includes(a.color) || s.supply[a.color] < 1) return 'bad_item_choice';
      break;
    default: break;
  }
  player.items.splice(idx, 1);
  s.itemTurn = s.turn;
  if (target && target.fx && target.fx.shield) {
    delete target.fx.shield; // one block, then it is gone
    ev.blocked = true;
    events.push(ev);
    return null;
  }
  switch (a.item) {
    case 'thief':
      target.tokens[a.color] -= 1; player.tokens[a.color] += 1; ev.color = a.color;
      break;
    case 'snatch': {
      const [card] = target.hand.splice(target.hand.findIndex((c) => c.id === a.cardId), 1);
      player.hand.push(card); ev.cardId = card.id;
      break;
    }
    case 'rush':
      target.fx = target.fx || {}; target.fx.rush = true;
      break;
    case 'gust': {
      const key = String(a.tier);
      const deck = s.decks[key];
      for (const c of s.table[key]) if (c) deck.push(c);
      shuffle(s, deck);
      s.table[key] = Array.from({ length: TABLE_SLOTS[key] }, () => deck.shift() ?? null);
      ev.tier = Number(a.tier);
      break;
    }
    case 'shield': player.fx = player.fx || {}; player.fx.shield = true; break;
    case 'coin': s.supply[a.color] -= 1; player.tokens[a.color] += 1; ev.color = a.color; break;
    case 'coupon': player.fx = player.fx || {}; player.fx.coupon = COUPON_DISCOUNT; break;
    case 'candy': player.fx = player.fx || {}; player.fx.candy = true; break;
    default: break;
  }
  events.push(ev);
  return null;
}

function doDiscard(s, player, { tokens }, events) {
  const need = tokenCount(player) - MAX_TOKENS;
  if (!tokens || typeof tokens !== 'object') return 'bad_discard';
  for (const k of Object.keys(tokens)) if (!TOKEN_KEYS.includes(k)) return 'bad_discard';
  for (const k of TOKEN_KEYS) {
    const v = tokens[k] ?? 0;
    if (!isCount(v) || v > player.tokens[k]) return 'bad_discard';
  }
  if (sumValues(tokens) !== need) return 'bad_discard_count';
  for (const k of TOKEN_KEYS) {
    const v = tokens[k] ?? 0;
    player.tokens[k] -= v;
    s.supply[k] += v;
  }
  events.push({ type: 'discard', player: s.current, tokens: { ...tokens } });
  toEvolvePhase(s, events);
  return null;
}

function doEvolve(s, player, { cardId }, events) {
  const option = evolveOptions(s, player).find((o) => o.cardId === cardId);
  if (!option) return 'cannot_evolve';
  if (player.fx && player.fx.candy) {
    const from = player.tableau.find((c) => c.id === cardId);
    const bonuses = getBonuses(player);
    const met = Object.entries(from.evolveReq).every(([c, n]) => bonuses[c] >= n);
    if (!met) delete player.fx.candy; // spent only when it was actually needed
  }
  let next;
  if (option.from === 'hand') {
    next = player.hand.splice(player.hand.findIndex((c) => c.id === option.nextId), 1)[0];
  } else {
    const found = findOnTable(s, option.nextId);
    next = takeFromTable(s, found.key, found.idx);
  }
  const idx = player.tableau.findIndex((c) => c.id === cardId);
  const [old] = player.tableau.splice(idx, 1, next);
  player.evolved.push(old);
  events.push({ type: 'evolve', player: s.current, from: old.id, to: next.id, source: option.from });
  endTurn(s, events);
  return null;
}

// ---------- turn flow ----------

function afterAction(s, events) {
  if (tokenCount(getCurrentPlayer(s)) > MAX_TOKENS) {
    s.phase = PHASES.DISCARD;
  } else {
    toEvolvePhase(s, events);
  }
}

function toEvolvePhase(s, events) {
  if (evolveOptions(s, getCurrentPlayer(s)).length > 0) s.phase = PHASES.EVOLVE;
  else endTurn(s, events);
}

// End-of-turn: trigger check runs AFTER evolution (evolving removes points).
function endTurn(s, events) {
  if (s.endTriggeredBy === null && getPoints(getCurrentPlayer(s)) >= WIN_POINTS) {
    s.endTriggeredBy = s.current;
    events.push({ type: 'endTriggered', player: s.current });
  }
  if (s.itemMode) {
    const me = getCurrentPlayer(s);
    if (me.fx) { delete me.fx.coupon; delete me.fx.rush; } // unused coupon / rushed turn end here
  }
  const next = (s.current + 1) % s.config.playerCount;
  if (s.endTriggeredBy !== null && next === s.startPlayer) {
    finishGame(s, events);
    return;
  }
  s.current = next;
  s.turn += 1;
  s.phase = PHASES.ACTION;
  // A shield lasts until its owner's next turn starts.
  if (s.itemMode && s.players[next].fx) delete s.players[next].fx.shield;
}

function finishGame(s, events) {
  s.phase = PHASES.FINISHED;
  s.ranking = getRanking(s);
  events.push({ type: 'gameEnd', ranking: s.ranking, stalled: s.stalled });
}
