// Shared constants for the game core. No DOM / Node built-ins allowed in src/core/.

export const COLORS = ['monster', 'super', 'hyper', 'heal', 'quick'];
export const MASTER = 'master';
export const TOKEN_KEYS = [...COLORS, MASTER];

export const MASTER_TOTAL = 5;
// Tokens per color by player count (WING rules: 3p removes 2 per color, 2p removes 3).
export const TOKENS_PER_COLOR = { 2: 4, 3: 5, 4: 7 };

export const MAX_TOKENS = 10;
export const MAX_HAND = 3;
export const WIN_POINTS = 21;

// Deck / table keys. Card.tier is 1 | 2 | 3 | 'rare' | 'legend'.
export const TIER_KEYS = ['1', '2', '3', 'rare', 'legend'];
export const RESERVABLE_TIER_KEYS = ['1', '2', '3'];
export const TABLE_SLOTS = { 1: 4, 2: 4, 3: 4, rare: 1, legend: 1 };
export const SPECIAL_TIER_KEYS = ['rare', 'legend'];

export const PHASES = {
  ACTION: 'action',
  DISCARD: 'discard',
  EVOLVE: 'evolve',
  FINISHED: 'finished',
};

// ---------- item mode (multiplayer event variant) ----------
// Every player starts with ITEMS_PER_PLAYER random items. An item is used in the
// player's own action phase, before the turn's action, at most one per turn.
export const ITEMS = ['thief', 'gust', 'rush', 'snatch', 'shield', 'coin', 'coupon', 'candy'];
export const ITEM_WEIGHT = { thief: 3, gust: 3, rush: 3, snatch: 1, shield: 3, coin: 3, coupon: 3, candy: 3 };
export const ITEMS_PER_PLAYER = 2;
export const ITEM_TARGETED = ['thief', 'rush', 'snatch']; // aimed at an opponent: a shield blocks them
export const COUPON_DISCOUNT = 2;
export const RUSH_TURN_MS = 10000;

// Rule interpretations the written rules leave open. Change here, not in engine logic.
export const RULE_CHOICES = {
  // Rare/legend purchase: the required master ball is paid IN ADDITION to any
  // master balls substituting for missing colors (matches design doc 2.2 "cost + master 1").
  specialMasterIsExtra: true,
  // Number of master balls a rare/legend card requires.
  specialMasterCount: 1,
};
