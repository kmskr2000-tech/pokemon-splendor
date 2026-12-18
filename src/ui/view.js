// Pure HTML-string renderers. Each takes the controller and returns markup; main.js owns the DOM.
// All text interpolated here comes from our own card data / constants (no user input).

import { COLORS, MASTER, PHASES, TOKEN_KEYS } from '../core/constants.js?v=1797558593';
import { getBonuses, getPoints, tokenCount, bonusList, isSpecial } from '../core/engine.js?v=1797558593';
import { BALLS, TRAINERS, evoText, ITEM_INFO } from './controller.js?v=1797558593';
import { dexSummary } from '../storage/store.js?v=1797558593';
import { ACHIEVEMENTS } from '../data/achievements.js?v=1797558593';
import { CHALLENGES, challengeProgress } from '../data/challenges.js?v=1797558593';
import { EVENT, FINAL, formatRemain, leaguePoints } from '../net/stats.js?v=1797558593';
import { MATCH_KEYS, MATCH_LABEL, finalKeyOf, myOpenMatch } from '../net/final.js?v=1797558593';
import { TONGUE_MAX, TONGUE_LEADER_BONUS } from '../net/session.js?v=1797558593';

const diffLabel = { easy: '쉬움', normal: '보통', hard: '어려움' };

const ASSET = 'assets';
export const ballSrc = (key) => `${ASSET}/items/${BALLS[key].file}.png`;
const pokeSrc = (dex) => `${ASSET}/pokemon/${dex}.png`;
const animSrc = (dex) => `${ASSET}/anim/${dex}.gif`;

// AI trainer face portraits by name.
const TRAINER_FACE = {
  '지우': 'trainer-jiwoo',
  '이슬': 'trainer-iseul',
  '웅이': 'trainer-woong',
  '로이': 'trainer-roy2',
};
export const trainerFaceSrc = (name) => TRAINER_FACE[name] ? `${ASSET}/trainers/${TRAINER_FACE[name]}.webp` : null;

const ballImg = (key, cls = 'miniball') => `<img class="${cls}" src="${ballSrc(key)}" alt="${BALLS[key].name}">`;
// Escape user-supplied text (multiplayer names). Card data is trusted; names are not.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const staticSprite = (card, cls = 'tiny') => `<img class="${cls}" src="${pokeSrc(card.dex)}" alt="">`;
const animSprite = (card) =>
  `<img class="sprite" src="${animSrc(card.dex)}" onerror="this.onerror=null;this.src='${pokeSrc(card.dex)}'" alt="${card.name}">`;

const tierLabel = { 1: '1단계', 2: '2단계', 3: '3단계', rare: '희귀', legend: '전설' };

// ---------- cards ----------

export function cardHTML(card, ctrl, { zone = 'table', buyable = false, buyableNext = false, animated = true, interactive = true } = {}) {
  const bonuses = bonusList(card);
  const special = isSpecial(card);
  const cost = COLORS.filter((c) => card.cost[c])
    .map((c) => `<span class="costchip">${ballImg(c)}${card.cost[c]}</span>`).join('')
    + (special ? `<span class="costchip">${ballImg(MASTER)}1</span>` : '');
  const classes = ['card', `b-${bonuses[0]}`, special ? card.tier : '', buyable ? 'buyable' : '', buyableNext && !buyable ? 'buyable-next' : ''].filter(Boolean).join(' ');
  const tag = special ? `<span class="tag ${card.tier}">${tierLabel[card.tier]}</span><br>` : '';
  const attrs = interactive ? `data-action="card" data-card="${card.id}" data-zone="${zone}"` : 'disabled';
  return `<button class="${classes}" ${attrs}>
    ${card.points ? `<span class="pts">${card.points}</span>` : ''}
    <span class="bonusicons">${bonuses.map((b) => ballImg(b, 'bonusdotimg')).join('')}</span>
    ${animated ? animSprite(card) : `<img class="sprite" src="${pokeSrc(card.dex)}" alt="${card.name}">`}
    <span class="nm">${tag}${card.name}</span>
    <span class="cost">${cost}</span>
    <span class="evo">${evoText(card, ctrl.cardsById)}</span>
  </button>`;
}

const emptySlot = () => '<div class="card empty"></div>';

function tierRow(ctrl, key) {
  const s = ctrl.state;
  const reservableDeck = ['1', '2', '3'].includes(key);
  const deckN = s.decks[key].length;
  const canDeck = reservableDeck && ctrl.canReserve() && deckN > 0;
  const deck = `<button class="deck px" ${canDeck ? `data-action="deck" data-tier="${key}"` : 'disabled'}>
      <b>${deckN}</b>${tierLabel[key]}</button>`;
  const cards = s.table[key].map((card) => (card ? cardHTML(card, ctrl, { buyable: ctrl.canBuy(card.id), buyableNext: ctrl.canBuyAfterTake(card.id) }) : emptySlot())).join('');
  return { deck, cards };
}

export function boardHTML(ctrl) {
  const rows = ['3', '2', '1'].map((key) => {
    const { deck, cards } = tierRow(ctrl, key);
    return `<div class="tier-row">${deck}<div class="cards">${cards}</div></div>`;
  }).join('');
  const rare = tierRow(ctrl, 'rare');
  const legend = tierRow(ctrl, 'legend');
  return `${rows}<div class="tier-row special">
    <div class="half">${rare.deck}<div class="cards">${rare.cards}</div></div>
    <div class="half">${legend.deck}<div class="cards">${legend.cards}</div></div>
  </div>`;
}

// ---------- header / opponents ----------

export function headerHTML(ctrl) {
  const s = ctrl.state;
  let badge;
  if (ctrl.finished) badge = '게임 종료';
  else if (ctrl.spectator) badge = `👀 관전 · ${ctrl.current.name} 차례`;
  else if (ctrl.isHumanTurn) badge = '▶ 당신의 차례';
  else badge = `${ctrl.current.name} 차례`;
  const last = ctrl.lastRound ? `<div class="lastround">마지막 라운드! ${s.players[s.endTriggeredBy].name}이(가) 21점 달성</div>` : '';
  const watchers = ctrl.mp && ctrl.mp.spectators ? ` · 👀 ${ctrl.mp.spectators}` : '';
  const netbadge = ctrl.mp ? `<div class="netbadge">📡 ${ctrl.spectator ? '관전 중' : `대전 ${ctrl.mp.names.length}인`}${watchers}</div>` : '';
  // Turn timer for multiplayer (90s limit).
  let timerHtml = '';
  if (ctrl.mp && typeof ctrl.mp.getTurnRemaining === 'function' && !ctrl.finished) {
    const remaining = ctrl.mp.getTurnRemaining();
    const urgent = remaining <= 10 ? ' urgent' : '';
    timerHtml = `<div class="turntimer${urgent}" id="turntimer">⏱ ${remaining}초</div>`;
  }
  return `<div class="header">
      <div class="title">포켓몬 스플렌더<small>POKEMON SPLENDOR · DOT EDITION</small></div>
      <div class="headbtns">
        <button class="rulesbtn" data-action="rules">룰 설명</button>
        <button class="rulesbtn opt" data-action="options" aria-label="설정">⚙</button>
      </div>
      <div class="turnwrap">
        ${netbadge}
        <div class="turn ${ctrl.isHumanTurn ? 'mine' : ''}">${badge}</div>
        ${timerHtml}
      </div>
    </div>${last}`;
}

const bonusPips = (p) => {
  const b = getBonuses(p);
  return COLORS.map((c) => `<span class="pip d-${c}" title="${BALLS[c].name}">${b[c]}</span>`).join('');
};

// Item mode: active effects on a player (public).
const fxChips = (p) => {
  const fx = p.fx || {};
  return `${fx.shield ? ' <span title="방어 중">🛡</span>' : ''}${fx.rush ? ' <span title="재촉당함">⏰</span>' : ''}${fx.coupon ? ' <span title="할인쿠폰">🎫</span>' : ''}${fx.candy ? ' <span title="이상한사탕">🍬</span>' : ''}`;
};

// Item mode: my items. Buttons work in my action phase, one item per turn.
function itemBarHTML(ctrl) {
  const s = ctrl.state;
  if (!s.itemMode || ctrl.spectator) return '';
  const me = ctrl.me;
  const can = ctrl.canUseItem();
  const used = s.itemTurn === s.turn && ctrl.isHumanTurn;
  const btns = (me.items || []).map((k) => `<button class="itembtn" data-action="item-open" data-item="${k}" ${can ? '' : 'disabled'}>${ITEM_INFO[k].icon} ${ITEM_INFO[k].name}</button>`).join('');
  const fx = fxChips(me);
  if (!btns && !fx) return '';
  return `<div class="itembar"><span class="itemlbl">🎒${used ? ' <small>(이번 턴 사용함)</small>' : ''}</span>${btns || '<small class="itemnone">아이템 없음</small>'}${fx ? `<span class="itemfx">${fx}</span>` : ''}</div>`;
}

function itemSheetHTML(ctrl, sh) {
  const s = ctrl.state;
  const info = ITEM_INFO[sh.item];
  const others = s.players.filter((p) => p.id !== ctrl.human);
  const head = `<div class="sheet-back" data-action="close"></div><div class="sheet wide">
    <div class="sheet-title">${info.icon} ${info.name}</div><p class="sheet-p">${info.desc}</p>`;
  const foot = (go = '') => `${ctrl.message ? `<div class="hint err">${ctrl.message}</div>` : ''}<div class="btnrow"><button class="btn ghost" data-action="close">취소</button>${go}</div></div>`;
  const needsTarget = ['thief', 'rush', 'snatch'].includes(sh.item);
  if (needsTarget && sh.target == null) {
    const list = others.map((p) => `<button class="btn alt" data-action="item-target" data-id="${p.id}">${esc(p.name)}${(p.fx || {}).shield ? ' 🛡' : ''}</button>`).join('');
    return `${head}<div class="olbl">■ 누구에게 쓸까요?</div><div class="btnrow col">${list}</div>${foot()}`;
  }
  const tg = needsTarget ? s.players[sh.target] : null;
  const tgLine = tg ? `<div class="olbl">■ 대상: ${esc(tg.name)}${(tg.fx || {}).shield ? ' <small>(🛡 방어 중 — 막힐 수 있어요)</small>' : ''}</div>` : '';
  if (sh.item === 'thief') {
    const cols = COLORS.filter((c) => tg.tokens[c] > 0).map((c) => `<button class="itempick" data-action="item-use" data-color="${c}">${ballImg(c, 'ballspr')}<small>${tg.tokens[c]}개</small></button>`).join('');
    return `${head}${tgLine}<div class="itempicks">${cols || '<div class="empty-note">가져올 볼이 없어요.</div>'}</div>${foot()}`;
  }
  if (sh.item === 'snatch') {
    const full = ctrl.me.hand.length >= 3;
    const cards = tg.hand.map((card) => `<button class="orsv" data-action="item-use" data-card="${card.id}" ${full ? 'disabled' : ''}>${staticSprite(card)}${card.name} <small>${tierLabel[card.tier]}${card.points ? ` · ${card.points}점` : ''}</small></button>`).join('');
    return `${head}${tgLine}${full ? '<p class="sheet-p">내 찜이 3장이라 가져올 수 없어요.</p>' : ''}<div class="ohand">${cards || '<div class="empty-note">찜한 카드가 없어요.</div>'}</div>${foot()}`;
  }
  if (sh.item === 'rush') return `${head}${tgLine}${foot('<button class="btn primary" data-action="item-use">사용</button>')}`;
  if (sh.item === 'gust') {
    const tiers = [3, 2, 1].map((t) => `<button class="btn alt" data-action="item-use" data-tier="${t}">${t}단계 새로 깔기</button>`).join('');
    return `${head}<div class="btnrow col">${tiers}</div>${foot()}`;
  }
  if (sh.item === 'coin') {
    const cols = COLORS.filter((c) => s.supply[c] > 0).map((c) => `<button class="itempick" data-action="item-use" data-color="${c}">${ballImg(c, 'ballspr')}<small>${s.supply[c]}개</small></button>`).join('');
    return `${head}<div class="itempicks">${cols}</div>${foot()}`;
  }
  return `${head}${foot('<button class="btn primary" data-action="item-use">사용</button>')}`;
}

export function opponentsHTML(ctrl) {
  const s = ctrl.state;
  // Spectators see every player up here (their bottom panel is hidden).
  return s.players.filter((p) => ctrl.spectator || p.id !== ctrl.human).map((p) => {
    const tk = TOKEN_KEYS.filter((k) => p.tokens[k] > 0)
      .map((k) => `<span class="otp">${ballImg(k, 'mini2')}${p.tokens[k]}</span>`).join('');
    return `
    <button class="opp px ${s.current === p.id && !ctrl.finished ? 'active' : ''}" data-action="opp" data-id="${p.id}">
      <div class="nm">${trainerFaceSrc(p.name) ? `<img class="tface" src="${trainerFaceSrc(p.name)}" alt="">` : ''}${p.isAI ? 'AI ' : '📡 '}${seatBadge(ctrl, p.id)}${esc(p.name)}</div>
      <div class="sc">${getPoints(p)}</div>
      <div class="olbl2">보너스(할인)</div>
      <div class="pips">${bonusPips(p)}</div>
      <div class="olbl2">가진 볼</div>
      <div class="otks2">${tk || '<span class="none">없음</span>'}</div>
      ${s.itemMode ? `<div class="oitems">${(p.items || []).map((k) => `<span class="oitem" title="${ITEM_INFO[k].name}">${ITEM_INFO[k].icon}</span>`).join('') || '<span class="oitemnone">🎒0</span>'}${fxChips(p)}</div>` : ''}
      <div class="meta">찜 ${p.hand.length} · 포켓몬 ${p.tableau.length}마리<br><span class="more">눌러서 자세히</span></div>
    </button>`;
  }).join('');
}

// ---------- supply ----------

export function supplyHTML(ctrl) {
  const s = ctrl.state;
  const sel = (c) => ctrl.balls.filter((x) => x === c).length;
  const canPick = ctrl.isHumanTurn && s.phase === PHASES.ACTION;
  return TOKEN_KEYS.map((k) => {
    const n = sel(k);
    const empty = s.supply[k] === 0;
    const pickable = canPick && k !== MASTER;
    return `<button class="ball ${n ? 'sel' : ''} ${empty ? 'empty' : ''}" data-color="${k}" ${pickable ? 'data-action="ball"' : 'disabled'}>
      <span class="ballwrap">${ballImg(k, 'ballspr')}${n ? `<span class="selcount">×${n}</span>` : ''}</span>
      <span class="bnm">${BALLS[k].name}</span><span class="cnt">${s.supply[k]}개</span></button>`;
  }).join('');
}

// ---------- my area ----------

function tokensHTML(ctrl) {
  const me = ctrl.me;
  const discarding = ctrl.isHumanTurn && ctrl.state.phase === PHASES.DISCARD;
  return TOKEN_KEYS.map((k) => {
    const d = ctrl.discard[k] || 0;
    const attr = discarding && me.tokens[k] > 0 ? `data-action="discard" data-token="${k}"` : 'disabled';
    const minus = discarding && d ? `<button class="tkminus" data-action="undiscard" data-token="${k}" aria-label="${BALLS[k].name} 반환 취소">−</button>` : '';
    return `<span class="tkwrap"><button class="mytk ${d ? 'dsel' : ''}" ${attr}>${ballImg(k, 'mytkimg')}<span>${me.tokens[k]}</span>${d ? `<em>-${d}</em>` : ''}</button>${minus}</span>`;
  }).join('');
}

function tableauHTML(ctrl) {
  const me = ctrl.me;
  if (!me.tableau.length) return '<div class="empty-note">아직 잡은 포켓몬이 없어요</div>';
  const evolvable = ctrl.evolvableIds();
  const groups = COLORS.map((c) => {
    const list = me.tableau.filter((card) => bonusList(card)[0] === c);
    if (!list.length) return '';
    return `<div class="grp g-${c}">${list.map((card) => `
      <button class="mp ${evolvable.has(card.id) ? 'evolvable' : ''}" data-action="view-card" data-card="${card.id}">${staticSprite(card)}
        <span>${card.name}${card.points ? ` <i>${card.points}점</i>` : ''}</span>
        ${bonusList(card).map((b) => ballImg(b, 'mini2')).join('')}
        ${evolvable.has(card.id) ? '<span class="ev">진화 가능!</span>' : ''}</button>`).join('')}</div>`;
  });
  return groups.join('');
}

function handHTML(ctrl) {
  const me = ctrl.me;
  if (!me.hand.length) return '<div class="empty-note">찜한 카드 없음 (최대 3장)</div>';
  return me.hand.map((card) => `
    <button class="rsv ${ctrl.canBuy(card.id) ? 'buyable' : ctrl.canBuyAfterTake(card.id) ? 'buyable-next' : ''}" data-action="card" data-card="${card.id}" data-zone="hand" ${ctrl.isHumanTurn ? '' : 'disabled'}>
      ${staticSprite(card)}${card.name} <small>${tierLabel[card.tier]}${card.points ? ` · ${card.points}점` : ''}</small></button>`).join('');
}

export function meHTML(ctrl) {
  const me = ctrl.me;
  const b = getBonuses(me);
  const tc = tokenCount(me);
  return `<div class="row1">
      <div class="who">${seatBadge(ctrl, ctrl.human)}${me.name}<span class="sc">${getPoints(me)}점</span></div>
      <div class="tkcount ${tc >= 10 ? 'full' : ''}">볼 ${tc}/10</div>
      <div class="evcount">진화 ${me.evolved.length}회</div>
    </div>
    <div class="lbl">■ 보너스 (할인)</div>
    <div class="pips big">${COLORS.map((c) => `<span class="pip d-${c}">${ballImg(c, 'mini2')}${b[c]}</span>`).join('')}</div>
    <div class="lbl">■ 보유 볼</div>
    <div class="mytokens">${tokensHTML(ctrl)}</div>
    <div class="lbl">■ 내 포켓몬 (${me.tableau.length})</div>
    <div class="mypoke">${tableauHTML(ctrl)}</div>
    <div class="lbl">■ 찜한 카드 (${me.hand.length}/3)</div>
    <div class="reserved">${handHTML(ctrl)}</div>`;
}

// ---------- action bar ----------

export function actionBarHTML(ctrl) {
  if (ctrl.finished) return '<div class="hint">게임이 끝났어요.</div>';
  return itemBarHTML(ctrl) + actionBarBodyHTML(ctrl);
}

function actionBarBodyHTML(ctrl) {
  const s = ctrl.state;
  if (!ctrl.isHumanTurn) {
    return aiToastHTML(ctrl) || `<div class="hint">${ctrl.current.name}이(가) 생각 중…</div>`;
  }
  const err = ctrl.message ? `<div class="hint err">${ctrl.message}</div>` : '';
  if (s.phase === PHASES.DISCARD) {
    const need = ctrl.discardNeed;
    const have = ctrl.discardCount();
    return `<div class="hint">볼이 10개를 넘었어요. 내 볼을 눌러 <b>${need}개</b> 반환하세요. 누를 때마다 +1, 빨간 − 로 되돌려요. (${have}/${need})</div>${err}
      <div class="btnrow"><button class="btn ghost" data-action="clear">초기화</button>
      <button class="btn primary" data-action="confirm-discard" ${have === need ? '' : 'disabled'}>${need}개 반환</button></div>`;
  }
  if (s.phase === PHASES.EVOLVE) {
    const opts = ctrl.evolveChoices().map((o) => {
      const from = ctrl.cardsById.get(o.cardId);
      const to = ctrl.cardsById.get(o.nextId);
      return `<button class="btn evo" data-action="evolve" data-card="${o.cardId}">${from.name} → ${to.name} 진화</button>`;
    }).join('');
    return `<div class="hint evohint">진화할 수 있어요! 한 마리만 골라 진화하거나 건너뛰세요.</div>${err}
      <div class="btnrow col">${opts}<button class="btn ghost" data-action="skip-evolve">진화 안 함</button></div>`;
  }
  if (ctrl.canPass()) {
    return `<div class="hint">할 수 있는 행동이 없어요.</div>
      <div class="btnrow"><button class="btn primary" data-action="pass">차례 넘기기</button></div>`;
  }
  const n = ctrl.balls.length;
  const valid = ctrl.pendingValid();
  const pe = ctrl.pendingError();
  let hint = '볼을 고르거나, 카드를 눌러 잡기·찜하기를 하세요.';
  if (n) {
    const names = ctrl.balls.map((c) => BALLS[c].name).join('·');
    hint = valid ? `${names} 선택! 가져가기를 눌러 턴을 마치세요.` : `${names} 선택 중 — ${pe ? ({ bad_ball_count: '서로 다른 볼을 3개까지 골라주세요.' }[pe] ?? '') : ''}`;
  }
  const label = n === 2 && ctrl.balls[0] === ctrl.balls[1] ? `${BALLS[ctrl.balls[0]].name} 2개 가져가기` : (n ? `볼 ${n}개 가져가기` : '볼 가져가기');
  return `<div class="hint">${hint}</div>${err}
    <div class="btnrow"><button class="btn ghost" data-action="clear" ${n ? '' : 'disabled'}>선택 취소</button>
    <button class="btn primary" data-action="confirm-balls" ${valid ? '' : 'disabled'}>${label}</button></div>`;
}

export function logHTML(ctrl) {
  if (!ctrl.log.length) return '';
  return `<div class="log">${ctrl.log.slice(-4).map((l) => `<div>${l}</div>`).join('')}</div>`;
}

export function aiToastHTML(ctrl) {
  const ev = ctrl.lastAIEvent;
  if (!ev || ctrl.isHumanTurn || ctrl.finished) return '';
  const p = ctrl.state.players[ev.player];
  if (!p) return '';
  let body = '';
  if (ev.type === 'takeBalls') body = `${ev.colors.map((c) => ballImg(c, 'ballspr')).join('')} 가져감`;
  else if (ev.type === 'takeTwo') body = `${ballImg(ev.color, 'ballspr')}<b>×2</b> 가져감`;
  else if (ev.type === 'buy') {
    const card = ctrl.cardsById.get(ev.cardId);
    body = card ? `${staticSprite(card)}<b>${card.name}</b> 잡음!` : '포켓몬 잡음!';
  } else if (ev.type === 'reserve') {
    const card = ev.cardId ? ctrl.cardsById.get(ev.cardId) : null;
    body = card ? `${staticSprite(card)}<b>${card.name}</b> 찜!` : '덱에서 찜!';
  } else if (ev.type === 'evolve') {
    const from = ctrl.cardsById.get(ev.from);
    const to = ctrl.cardsById.get(ev.to);
    body = from && to ? `${staticSprite(from)} → ${staticSprite(to)}<b>진화!</b>` : '진화!';
  } else return '';
  return `<div class="aitoast"><span class="who">${p.isAI ? 'AI ' : ''}${esc(p.name)}</span><span class="what">${body}</span></div>`;
}

// ---------- sheet + overlays ----------

function oppSheetHTML(p, ctrl) {
  const b = getBonuses(p);
  const tokens = TOKEN_KEYS.filter((k) => p.tokens[k] > 0)
    .map((k) => `<span class="otk">${ballImg(k, 'mini2')}${p.tokens[k]}</span>`).join('') || '없음';
  const groups = COLORS.map((c) => {
    const list = p.tableau.filter((card) => bonusList(card)[0] === c);
    if (!list.length) return '';
    return `<div class="grp g-${c}">${list.map((card) => `
      <button class="mp" data-action="view-card" data-card="${card.id}" data-from="opp" data-pid="${p.id}">${staticSprite(card)}<span>${card.name}${card.points ? ` <i>${card.points}점</i>` : ''}</span></button>`).join('')}</div>`;
  }).join('');
  const hand = p.hand.length
    ? p.hand.map((card) => `<button class="orsv" data-action="view-card" data-card="${card.id}" data-from="opp" data-pid="${p.id}">${staticSprite(card)}${card.name} <small>${tierLabel[card.tier]}${card.points ? ` · ${card.points}점` : ''}</small></button>`).join('')
    : '<div class="empty-note">없음</div>';
  return `<div class="sheet-back" data-action="close"></div><div class="sheet wide">
    <div class="sheet-title">${trainerFaceSrc(p.name) ? `<img class="tface big" src="${trainerFaceSrc(p.name)}" alt="">` : ''}${p.isAI ? 'AI ' : ''}${esc(p.name)} <small>· ${getPoints(p)}점 · 진화 ${p.evolved.length}회</small></div>
    <div class="olbl">■ 보너스 (할인)</div>
    <div class="pips big">${COLORS.map((c) => `<span class="pip d-${c}">${ballImg(c, 'mini2')}${b[c]}</span>`).join('')}</div>
    <div class="olbl">■ 가진 볼 (${tokenCount(p)}/10)</div>
    <div class="otks">${tokens}</div>
    <div class="olbl">■ 포켓몬 (${p.tableau.length}마리)</div>
    <div class="opoke">${groups || '<div class="empty-note">아직 없음</div>'}</div>
    ${ctrl.state.itemMode ? `<div class="olbl">■ 아이템 (${(p.items || []).length})</div>
    <div class="oitemlist">${(p.items || []).map((k) => `<div class="oitemrow"><b>${ITEM_INFO[k].icon} ${ITEM_INFO[k].name}</b> <small>${ITEM_INFO[k].desc}</small></div>`).join('') || '<div class="empty-note">없음</div>'}${fxChips(p) ? `<div class="oitemrow">적용 중:${fxChips(p)}</div>` : ''}</div>` : ''}
    <div class="olbl">■ 찜한 카드 (${p.hand.length}/3)</div>
    <div class="ohand">${hand}</div>
    <div class="btnrow"><button class="btn primary" data-action="close">닫기</button></div></div>`;
}

// have/need per color when the player can't afford a card (red = short)
function shortfallHTML(player, card) {
  const bonuses = getBonuses(player);
  const parts = COLORS.map((c) => {
    const need = Math.max(0, (card.cost[c] || 0) - bonuses[c]);
    if (!need) return '';
    const have = player.tokens[c] || 0;
    return `<span class="need ${have >= need ? 'ok' : 'lack'}">${ballImg(c, 'mini2')}${have}/${need}</span>`;
  }).join('');
  const masterNote = isSpecial(card) && !(player.tokens[MASTER] > 0)
    ? `<span class="need lack">${ballImg(MASTER, 'mini2')}마스터볼 필요</span>` : '';
  return parts + masterNote || '볼이 부족해요';
}

export function sheetHTML(ctrl) {
  const sh = ctrl.sheet;
  if (!sh) return '';
  if (sh.kind === 'item') return itemSheetHTML(ctrl, sh);
  if (sh.kind === 'opp') {
    const p = ctrl.state.players[sh.playerId];
    return p ? oppSheetHTML(p, ctrl) : '';
  }
  if (sh.kind === 'view') {
    const card = ctrl.cardsById.get(sh.cardId);
    if (!card) return '';
    const backBtn = sh.from && sh.from.kind === 'opp'
      ? `<button class="btn alt" data-action="view-back">← 상대 정보로</button>` : '';
    return `<div class="sheet-back" data-action="close"></div><div class="sheet">
      <div class="sheet-card">${cardHTML(card, ctrl, { interactive: false })}</div>
      <div class="sheet-info">
        <div class="sheet-title">${card.name}</div>
        <div class="paylbl">보너스</div>
        <div class="pay">${bonusList(card).map((b) => ballImg(b)).join(' ')}</div>
        <div class="paylbl">진화 정보</div>
        <div class="evoinfo">${evoText(card, ctrl.cardsById)}</div>
      </div>
      <div class="btnrow">${backBtn}<button class="btn primary" data-action="close">닫기</button></div></div>`;
  }
  if (sh.kind === 'deck') {
    return `<div class="sheet-back" data-action="close"></div><div class="sheet">
      <div class="sheet-title">${tierLabel[sh.tier]} 덱 맨 위 카드</div>
      <p class="sheet-p">뒷면 그대로 찜해요. 마스터볼이 남아 있으면 1개를 받아요.</p>
      <div class="btnrow"><button class="btn ghost" data-action="close">닫기</button>
      <button class="btn primary" data-action="reserve-deck" data-tier="${sh.tier}" ${ctrl.canReserve() ? '' : 'disabled'}>찜하기</button></div></div>`;
  }
  const card = ctrl.cardsById.get(sh.cardId);
  const inHand = ctrl.zone(card.id) === 'hand';
  const pay = ctrl.payment(card.id);
  let payText, payCls;
  if (pay) {
    payCls = '';
    payText = TOKEN_KEYS.filter((k) => pay[k]).map((k) => `${ballImg(k)}${pay[k]}`).join(' ') || '무료!';
  } else {
    payCls = 'no';
    payText = shortfallHTML(ctrl.me, card);
  }
  const canReserve = !inHand && !isSpecial(card) && ctrl.canReserve();
  const reserveNote = inHand ? '' : isSpecial(card) ? '희귀·전설은 찜 불가' : !ctrl.canReserve() ? '찜 한도(3장) 초과' : '';
  const masterLeft = ctrl.state.supply[MASTER] > 0;
  const reserveLabel = masterLeft ? '찜하기 (+마스터볼)' : '찜하기 (마스터볼 품절)';
  return `<div class="sheet-back" data-action="close"></div><div class="sheet">
    <div class="sheet-card">${cardHTML(card, ctrl, { interactive: false })}</div>
    <div class="sheet-info">
      <div class="sheet-title">${card.name}</div>
      <div class="paylbl">내가 낼 볼 (보너스 할인 적용)</div>
      <div class="pay ${payCls}">${payText}</div>
      ${reserveNote ? `<div class="note">${reserveNote}</div>` : ''}
    </div>
    <div class="btnrow col">
      <button class="btn primary" data-action="buy" data-card="${card.id}" ${pay ? '' : 'disabled'}>포켓몬 잡기</button>
      ${inHand ? '' : `<button class="btn alt" data-action="reserve" data-card="${card.id}" ${canReserve ? '' : 'disabled'}>${reserveLabel}</button>`}
      <button class="btn ghost" data-action="close">닫기</button>
    </div></div>`;
}

export function startHTML({ save = null, dex = null, cards = [], options = null, notice = '' } = {}) {
  const sum = dex ? dexSummary(dex, cards) : null;
  const diff = options?.difficulty ?? 'normal';
  const resume = save
    ? `<button class="btn primary resume" data-action="resume">이어하기<small>${save.humanName} · ${save.game.turn}턴째 · ${new Date(save.savedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small></button>`
    : '';
  return `<div class="overlay"><div class="panel">
    <div class="title big">포켓몬 스플렌더<small>POKEMON SPLENDOR · DOT EDITION</small></div>
    ${notice ? `<p class="sheet-p warn">${esc(notice)}</p>` : ''}
    <p class="sheet-p">트레이너를 골라 AI 3명과 4인전을 시작해요.<br>21점을 먼저 모으는 트레이너가 승리!</p>
    ${resume}
    <div class="tiles">${TRAINERS.map((t, i) => `<button class="tile t${i}" data-action="start" data-name="${t}">${trainerFaceSrc(t) ? `<img class="tileface" src="${trainerFaceSrc(t)}" alt="">` : `<span class="tilebox"></span>`}${t}</button>`).join('')}</div>
    <div class="difflabel">AI 난이도</div>
    <div class="diffrow">
      ${[['easy', '쉬움'], ['normal', '보통'], ['hard', '어려움']].map(([v, l]) =>
        `<button class="diffbtn ${diff === v ? 'sel' : ''}" data-action="difficulty" data-v="${v}">${l}</button>`).join('')}
    </div>
    <p class="sheet-p">AI의 플레이 스타일(전문화·견제·균형)은 매 게임 랜덤으로 정해져요. 🤫</p>
    ${save ? '<p class="sheet-p warn">새로 시작하면 저장된 게임은 사라져요.</p>' : ''}
    <div class="btnrow"><button class="btn alt" data-action="dex">도감 ${sum ? `${sum.caught}/${sum.total}` : ''}</button>
    <button class="btn alt" data-action="rules">룰 설명</button>
    <button class="btn alt" data-action="options">⚙ 설정</button></div>
    <div class="btnrow"><button class="btn alt" data-action="achv">🏆 업적</button>
    <button class="btn alt" data-action="records">📊 기록</button>
    <button class="btn alt" data-action="challenge">🎯 챌린지</button></div>
    <div class="btnrow"><button class="btn primary" data-action="tutorial">튜토리얼 (처음 하세요?)</button></div>
    <div class="btnrow"><button class="btn primary" data-action="net">📡 대전 (2~4인 멀티플레이)</button></div>
  </div></div>`;
}

export function rulesHTML() {
  return `<div class="overlay"><div class="panel rulespanel">
    <div class="title big">룰 설명</div>
    <div class="rules">
      <h4>■ 목표</h4>
      <p><b>21점</b>을 먼저 모으면 마지막 라운드! 전원이 같은 턴 수를 마치면 종료, 최고점이 승리해요.</p>
      <h4>■ 내 차례에 하는 일 (하나만 선택)</h4>
      <p>① <b>서로 다른 볼 3개</b> 가져오기 (마스터볼 제외)<br>
      ② <b>같은 볼 2개</b> 가져오기 (공급처에 4개 이상 남았을 때만)<br>
      ③ <b>카드 찜하기</b> (최대 3장, 마스터볼 1개를 받아요 · 마스터볼은 5개 한정이라 품절되면 찜만 돼요 · 희귀/전설은 찜 불가)<br>
      ④ <b>포켓몬 잡기</b> (볼을 내고 카드를 가져와요)<br>
      <span style="color:#4ade80">■</span> <b>초록 테두리</b>=지금 바로 잡을 수 있음 · <span style="color:#60a5fa">■</span> <b>파랑 테두리</b>=고른 볼을 가져가면 다음 턴에 잡을 수 있음</p>
      <h4>■ 보너스 = 할인</h4>
      <p>잡은 포켓몬의 보너스 1개(희귀/전설은 2개)마다 해당 볼 1개씩 영구 할인! 게임 끝까지 유지돼요.</p>
      <h4>■ 진화</h4>
      <p>내 턴이 끝나면, 필요한 보너스를 가진 포켓몬은 다음 단계로 <b>진화</b>할 수 있어요. 점수와 보너스가 올라가요. (1→2→3단계만 가능)</p>
      <h4>■ 볼 10개 제한</h4>
      <p>마스터볼 포함 10개를 넘기면, 초과분을 골라 반환해야 해요.</p>
      <h4>■ 마스터볼</h4>
      <p>어떤 볼이든 1개로 대체할 수 있는 만능 볼! <b>희귀/전설 포켓몬을 잡으려면 마스터볼 1개가 꼭 필요</b>해요.</p>
      <h4>■ 동점 처리</h4>
      <p>① 진화 횟수가 많은 쪽 → ② 그래도 동점이면 앞면 포켓몬이 적은 쪽이 이겨요.</p>
    </div>
    <div class="btnrow"><button class="btn primary" data-action="rules-close">닫기</button></div>
  </div></div>`;
}

export function tutorialHTML(tut) {
  if (!tut) return '';
  const steps = [
    `<b>STEP 1</b> 볼을 모아보세요!<br>서로 다른 볼 3개를 누른 뒤 <b>[가져가기]</b>를 누르세요.`,
    `<b>STEP 2</b> 포켓몬을 잡아보세요!<br>카드를 누르면 필요한 볼을 확인할 수 있어요. 볼이 모자라면 몇 턴 더 모아보세요.`,
    `<b>STEP 3</b> 보너스 획득!<br>잡은 포켓몬의 보너스 색 볼은 게임 끝까지 1개씩 영구 할인돼요.`,
    `<b>STEP 4</b> 21점을 먼저 모으면 승리!<br>카드를 미리 <b>[찜하기]</b>로 확보하거나, 보너스를 모아 <b>진화</b>시켜보세요. 행운을 빌어요!`,
  ];
  const last = tut.step >= steps.length - 1;
  const mid = tut.step === 2;
  return `<div class="tutbanner">
    <div class="tuttext">${steps[Math.min(tut.step, steps.length - 1)]}</div>
    <div class="tutbtns">
      ${mid ? '<button class="btn primary" data-action="tut-next">다음</button>' : ''}
      ${last ? '<button class="btn primary" data-action="tut-done">시작하기</button>' : ''}
      <button class="btn ghost" data-action="tut-skip">건너뛰기</button>
    </div>
  </div>`;
}

export function optionsHTML(options) {
  return `<div class="overlay"><div class="panel">
    <div class="title big">설정</div>
    <button class="optrow" data-action="toggle-help">
      <span>초보자 팁 표시</span>
      <span class="toggle ${options.beginnerHelp ? 'on' : ''}">${options.beginnerHelp ? '켬' : '끔'}</span>
    </button>
    <p class="sheet-p">게임 중 상황에 맞는 도움말을 보여줘요.</p>
    <button class="optrow" data-action="toggle-bgm">
      <span>🎵 배경음악</span>
      <span class="toggle ${options.bgm ? 'on' : ''}">${options.bgm ? '켬' : '끔'}</span>
    </button>
    <button class="optrow" data-action="toggle-sfx">
      <span>🔔 효과음</span>
      <span class="toggle ${options.sfx ? 'on' : ''}">${options.sfx ? '켬' : '끔'}</span>
    </button>
    <button class="optrow" data-action="toggle-turn-notify">
      <span>⏰ 내 차례 알림</span>
      <span class="toggle ${options.turnNotify === false ? '' : 'on'}">${options.turnNotify === false ? '끔' : '켬'}</span>
    </button>
    <p class="sheet-p">내 차례가 오면 배너·진동·소리로 알려줘요. 켤 때 브라우저 알림 권한을 허용하면 다른 탭에 있어도 알림이 와요.</p>
    <div class="btnrow"><button class="btn ghost" data-action="restart">타이틀로 돌아가기</button></div>
    <div class="btnrow"><button class="btn primary" data-action="options-close">닫기</button></div>
  </div></div>`;
}

function beginnerTip(ctrl) {
  const s = ctrl.state;
  if (s.phase === PHASES.DISCARD) return '볼이 10개를 넘었어요. 아래 내 볼을 눌러 초과분을 반환하세요.';
  if (s.phase === PHASES.EVOLVE) return '진화 찬스! 조건을 만족한 포켓몬을 진화시키면 점수와 보너스가 올라가요.';
  if (!ctrl.isHumanTurn) return null;
  const n = ctrl.balls.length;
  if (n > 0) {
    return ctrl.pendingValid()
      ? '좋아요! [가져가기]를 누르면 볼을 가져오고 턴이 끝나요.'
      : '서로 다른 볼 3개, 또는 같은 볼 2개(공급처에 4개 이상 남았을 때)를 고를 수 있어요.';
  }
  for (const key of ['1', '2', '3', 'rare', 'legend']) {
    for (const card of s.table[key] || []) {
      if (card && ctrl.canBuy(card.id)) return '지금 바로 잡을 수 있는 포켓몬이 있어요! 반짝이는 카드를 눌러보세요.';
    }
  }
  return '21점이 목표! 볼을 모아서 포켓몬을 잡으세요. 보너스가 쌓이면 할인이 커져요.';
}

export function helpHTML(ctrl, options, tutorial) {
  if (!options.beginnerHelp || !ctrl || ctrl.finished || tutorial) return '';
  const tip = beginnerTip(ctrl);
  if (!tip) return '';
  return `<div class="helpbanner"><span class="helptag">TIP</span><span>${tip}</span></div>`;
}

// Ball cost of a card as icon chips (dex + detail). Special cards also need 1 master ball.
export function costChipsHTML(card) {
  const chips = COLORS.filter((c) => card.cost[c])
    .map((c) => `<span class="dexchip">${ballImg(c, 'dexball')}${card.cost[c]}</span>`).join('');
  return chips + (isSpecial(card) ? `<span class="dexchip">${ballImg(MASTER, 'dexball')}1</span>` : '');
}

function dexDetailHTML(card, caught, cards) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const name = caught ? card.name : '???';
  const bonuses = bonusList(card).map((b) => `${ballImg(b, 'dexball')}${BALLS[b].name}`).join(' ');
  return `<div class="dexdetail">
    <img class="${caught ? '' : 'sil'}" src="${pokeSrc(card.dex)}" alt="">
    <div class="dexdinfo">
      <div class="dexdname">${name} <small>${tierLabel[card.tier]}${card.points ? ` · ${card.points}점` : ''}</small></div>
      <div class="paylbl">필요한 볼</div>
      <div class="dexcost">${costChipsHTML(card)}</div>
      <div class="paylbl">보너스 (할인)</div>
      <div class="dexcost">${bonuses}</div>
      <div class="paylbl">진화 정보</div>
      <div class="evoinfo">${evoText(card, byId)}</div>
    </div>
    <button class="btn ghost" data-action="dex-detail-close">접기</button>
  </div>`;
}

export function dexHTML(dex, cards, detailId = null) {
  const sum = dexSummary(dex, cards);
  const order = { 1: 1, 2: 2, 3: 3, rare: 4, legend: 5 };
  const list = [...cards].sort((a, b) => order[a.tier] - order[b.tier] || a.dex - b.dex);
  const cell = (c) => {
    const e = dex.caught[c.id];
    const head = e
      ? `<img src="${pokeSrc(c.dex)}" alt="${c.name}"><span class="dn">${c.name}</span><span class="dc">×${e.n}${e.evolved ? ` · 진화 ${e.evolved}` : ''}</span>`
      : `<img class="sil" src="${pokeSrc(c.dex)}" alt=""><span class="dn">???</span><span class="dc">${tierLabel[c.tier]}</span>`;
    const bonus = bonusList(c).map((b) => ballImg(b, 'dexball')).join('');
    return `<button class="dexcell${e ? ' got' : ''}" data-action="dex-card" data-card="${c.id}">${head}<span class="dexcost">${costChipsHTML(c)}</span><span class="dc">${bonus} 보너스${c.points ? ` · ${c.points}점` : ''}</span></button>`;
  };
  const g = dex.games;
  const detailCard = detailId ? cards.find((c) => c.id === detailId) : null;
  const detail = detailCard ? dexDetailHTML(detailCard, !!dex.caught[detailCard.id], cards) : '';
  return `<div class="overlay"><div class="panel dexpanel">
    <div class="title big">도감<small>잡은 포켓몬 ${sum.caught}/${sum.total} · ${g.played}판 ${g.won}승</small></div>
    <p class="sheet-p">포켓몬을 누르면 필요한 볼과 진화 정보를 크게 볼 수 있어요.</p>
    ${detail}
    <div class="dexgrid">${list.map(cell).join('')}</div>
    <div class="btnrow"><button class="btn primary" data-action="dex-close">닫기</button></div>
  </div></div>`;
}

export function endHTML(ctrl) {
  const s = ctrl.state;
  const rows = s.ranking.map((r) => {
    const p = s.players[r.player];
    return `<tr class="${r.rank === 1 ? 'win' : ''} ${p.id === ctrl.human && !ctrl.spectator ? 'me' : ''}"><td>${r.rank}</td><td>${p.isAI ? 'AI ' : ''}${p.name}</td><td>${r.points}점</td><td>진화 ${r.evolutions}</td><td>${r.pokemon}마리</td></tr>`;
  }).join('');
  const top = !ctrl.spectator && s.ranking[0].player === ctrl.human;
  const scoreLine = ctrl.lastScore != null
    ? `<p class="scoreline">승리 점수 <b>${ctrl.lastScore}</b>${ctrl.lastBest ? ' <span class="newbest">NEW!</span>' : ''}</p>`
    : '';
  return `<div class="overlay"><div class="panel">
    <div class="title big">${top ? '우승!' : '게임 종료'}<small>${s.stalled ? '아무도 행동할 수 없어 종료됐어요' : '최종 순위'}</small></div>
    <table class="rank">${rows}</table>
    ${scoreLine}
    <p class="sheet-p">동점은 진화 횟수가 많은 쪽 → 앞면 포켓몬 수가 적은 쪽이 이겨요.</p>
    <div class="btnrow"><button class="btn alt" data-action="dex">도감</button>
    <button class="btn primary" data-action="restart">${ctrl.spectator ? '관전 끝내기' : '다시 하기'}</button></div>
  </div></div>`;
}

export function achvHTML(unlocked) {
  const rows = ACHIEVEMENTS.map((a) => {
    const got = !!unlocked[a.id];
    return `<div class="achvrow ${got ? 'got' : ''}"><span class="achvicon">${got ? a.icon : '🔒'}</span>
      <div><b>${a.name}</b><br><small>${a.desc}</small></div></div>`;
  }).join('');
  const n = Object.keys(unlocked).length;
  return `<div class="overlay"><div class="panel">
    <div class="title big">업적<small>${n}/${ACHIEVEMENTS.length} 달성</small></div>
    <div class="achvlist">${rows}</div>
    <div class="btnrow"><button class="btn primary" data-action="achv-close">닫기</button></div>
  </div></div>`;
}

export function recordsHTML(records) {
  const hist = records.history.slice().reverse().map((h) =>
    `<tr><td>${h.won ? '🏆' : '─'}</td><td>${h.score}</td><td>${h.points}점</td><td>${h.turns}턴</td><td>${diffLabel[h.difficulty] || ''}</td></tr>`).join('');
  return `<div class="overlay"><div class="panel">
    <div class="title big">기록<small>최고 ${records.best}점 · ${records.wins}승/${records.games}전</small></div>
    ${hist ? `<table class="rank"><tr><th></th><th>점수</th><th>결과</th><th>턴</th><th>난이도</th></tr>${hist}</table>` : '<p class="sheet-p">아직 기록이 없어요.</p>'}
    <div class="btnrow"><button class="btn primary" data-action="records-close">닫기</button></div>
  </div></div>`;
}

export function challengeListHTML(completed) {
  const rows = CHALLENGES.map((c) => {
    const done = !!completed[c.id];
    return `<button class="chalrow" data-action="challenge-start" data-id="${c.id}">
      <span class="chalicon">${done ? '✅' : '🎯'}</span>
      <div><b>${c.name}</b><br><small>${c.desc}</small></div></button>`;
  }).join('');
  return `<div class="overlay"><div class="panel">
    <div class="title big">챌린지<small>${Object.keys(completed).length}/${CHALLENGES.length} 클리어</small></div>
    <div class="achvlist">${rows}</div>
    <div class="btnrow"><button class="btn primary" data-action="challenge-close">닫기</button></div>
  </div></div>`;
}

export function challengeBannerHTML(ctrl) {
  if (!ctrl?.challenge || ctrl.challengeDone || ctrl.finished) return '';
  const p = challengeProgress(ctrl.challenge, ctrl, getPoints, bonusList);
  const left = Math.max(0, ctrl.challenge.maxTurns - ctrl.humanTurns);
  return `<div class="chbanner"><span>🎯 ${ctrl.challenge.name}</span><span>${p.cur}/${p.target}${p.label}</span><span>남은 턴 ${left}</span></div>`;
}

export function challengeEndHTML(won, challenge) {
  return `<div class="overlay"><div class="panel">
    <div class="title big">${won ? '챌린지 성공!' : '챌린지 실패'}<small>${challenge.name}</small></div>
    <p class="sheet-p">${won ? '목표를 달성했어요! 🎉' : `목표: ${challenge.desc}`}</p>
    <div class="btnrow"><button class="btn alt" data-action="challenge">다른 챌린지</button>
    <button class="btn primary" data-action="restart">타이틀로</button></div>
  </div></div>`;
}

// ---------- multiplayer lobby ----------

// ---------- multiplayer rejoin ----------

// Event banner: time left (live via .evtimer) and the current leader(s).
export function eventBannerHTML(rows, now = Date.now()) {
  const over = now >= EVENT.end;
  const tops = (rows || []).filter((r) => r.rank === 1 && r.wins > 0);
  const lead = rows == null ? '불러오는 중…'
    : tops.length ? `${tops.map((r) => esc(r.name)).join(', ')} <b>${tops[0].wins}승</b>`
      : '아직 없음';
  return `<div class="evbanner" data-action="net-stats" data-tab="event">
    <div class="evtitle">🎒 ${EVENT.title}${over ? ' 종료' : ''}</div>
    <div class="evline">${over ? '리그 최종 1위' : '현재 1위'} 👑 ${lead}</div>
    <div class="evline">${over ? '리그가 끝났어요' : `⏳ 리그 마감까지 <span class="evtimer">${formatRemain(EVENT.end - now)}</span>`}</div>
  </div>`;
}

// One bracket line: "4강 1경기  👑A 1 : 0 B  (status)".
function matchLineHTML(m, myPid) {
  if (!m) return '';
  const nm = (p) => `${p.seed === 1 ? '👑' : ''}${esc(p.name)}${p.pid === myPid ? ' (나)' : ''}`;
  const st = m.winner ? `${esc(m.winner.name)} 승${m.forfeit ? ' (부전승)' : ''}` : '진행 중';
  return `<div class="finmatch ${m.winner ? 'over' : 'live'}"><span class="fm-label">${m.label}</span>
    <span class="fm-a ${m.winner === m.a ? 'won' : ''}">${nm(m.a)}</span><b class="fm-score">${m.sa} : ${m.sb}</b><span class="fm-b ${m.winner === m.b ? 'won' : ''}">${nm(m.b)}</span>
    <span class="fm-st">${st} · ${m.need}선승</span></div>`;
}

// Final tournament banner: follows the tournament phase. Before the league ends
// it is a teaser that opens the rules; afterwards it opens the final tab.
export function finalBannerHTML(rows, fin, myPid = '', now = Date.now()) {
  if (fin && fin.phase !== 'league') {
    let body;
    if (fin.phase === 'none') body = '<div class="finline">진출자가 4명이 안 돼 토너먼트가 열리지 않아요.</div>';
    else if (fin.phase === 'pick') {
      body = `<div class="finline names">${fin.seeds.map((s) => `${s.seed === 1 ? '👑' : ''}${esc(s.name)} <b>${s.lp}</b>`).join(' · ')}</div>
        <div class="finline">👑 ${esc(fin.seeds[0].name)}이(가) 4강 상대 지명 중 · 남은 시간 <span class="evtimer" data-end="${FINAL.pickBy}">${formatRemain(FINAL.pickBy - now)}</span></div>`;
    } else if (fin.phase === 'done') {
      body = `<div class="finline champ">🏆 최종 우승 <b>${esc(fin.champion.name)}</b> (${fin.champion.total}점)</div>
        <div class="finline"><small>${fin.table.map((r) => `${esc(r.name)} ${r.total}`).join(' · ')}</small></div>`;
    } else {
      const ms = fin.phase === 'semis' ? [fin.matches.S1, fin.matches.S2] : [fin.matches.F1, fin.matches.T3];
      body = `${ms.map((m) => matchLineHTML(m, myPid)).join('')}
        <div class="finline"><small>자정 마감까지 <span class="evtimer" data-end="${FINAL.end}">${formatRemain(FINAL.end - now)}</span></small></div>`;
    }
    const mine = myOpenMatch(fin, myPid);
    return `<div class="finbanner" data-action="net-stats" data-tab="final">
      <div class="fintitle">🏆 ${FINAL.title} <small>${{ pick: '상대 지명', semis: '4강', finals: '결승', done: '종료', none: '' }[fin.phase] || ''}</small></div>
      ${body}</div>
      ${mine ? `<div class="btnrow"><button class="btn primary finenter" data-action="net-final-enter" data-key="${mine.key}">🏆 내 경기 입장 · ${mine.label}</button></div>` : ''}`;
  }
  return finalTeaserHTML(rows, now);
}

function finalTeaserHTML(rows, now = Date.now()) {
  const lp = leaguePoints(rows || []).slice(0, FINAL.slots);
  const names = rows == null ? '불러오는 중…'
    : lp.length ? lp.map((r) => `${r.seed === 1 ? '👑' : ''}${esc(r.name)} <b>${r.lp}</b>`).join(' · ')
      : '아직 없음';
  const leagueOver = now >= EVENT.end;
  return `<div class="finbanner" data-action="net-notice">
    <div class="fintitle">🏆 ${FINAL.title} <small>${FINAL.dayLabel}</small></div>
    <div class="finline">${leagueOver ? '진출 확정' : '현재 진출권 (리그 점수)'}</div>
    <div class="finline names">${names}</div>
    <div class="finline"><small>리그 점수 + 1:1 토너먼트 점수 = 최종 우승 · 탭해서 규칙 보기</small></div>
  </div>`;
}

// Event rules notice (shown once per player, reopenable from the lobby).
export function noticeHTML() {
  const [p1, p2, p3, p4] = FINAL.points;
  const items = Object.values(ITEM_INFO).map((it) => `• ${it.icon} <b>${it.name}</b>: ${it.desc}`).join('<br>');
  return `<div class="overlay"><div class="panel netpanel">
    <div class="title">📢 2차 이벤트 공지 <small>🎒 아이템전</small></div>
    <div class="rules notice">
      <h4>■ 🎒 아이템전이란</h4>
      <p>• 방 만들 때 <b>아이템전 켜기</b>를 고르면 돼요 (이벤트 기간엔 기본으로 켜져 있어요).<br>
      • 시작할 때 각자 <b>무작위 아이템 2개</b>를 받아요. 게임 중 추가로 얻지는 못해요.<br>
      • 서로 가진 아이템은 <b>모두 공개</b>예요. 상대 칸의 아이콘을 보거나 눌러서 확인하세요.<br>
      • 내 차례에 행동하기 <b>전에</b>, 한 턴에 <b>1개</b>만 쓸 수 있어요. 쓰고 나서 평소처럼 행동해요.<br>
      • <b>사람끼리만</b> (AI 좌석 없음). 포켓몬·비용 등 나머지 규칙은 그대로예요.</p>
      <h4>■ 아이템 8종</h4>
      <p>${items}</p>
      <h4>■ 아이템전 리그 (3일)</h4>
      <p>• 기간: <b>${EVENT.startLabel} ~ ${EVENT.endLabel}</b><br>
      • <b>아이템전 방</b>에서 끝난 판의 승수만 집계. 모두 0승에서 시작.<br>
      • 단독 1등만 승리. 일반전 방은 집계되지 않아요.<br>
      • 😝 메롱: 모두 한 판 ${TONGUE_MAX}번, 현재 1위는 ${TONGUE_MAX + TONGUE_LEADER_BONUS}번.</p>
      <h4>■ 🏆 아이템전 파이널 (${FINAL.dayLabel} 하루)</h4>
      <p>• 진출: 리그 <b>상위 ${FINAL.slots}명</b><br>
      • 리그 점수: <b>${FINAL.leagueMax} × 내 승수 ÷ 1위 승수</b> (0.5점 단위)<br>
      • <b>1:1 아이템전</b>. 4강·3·4위전 3판 2선승, 결승 5판 3선승<br>
      • 토너먼트 점수: 우승 <b>${p1}</b> / 준우승 <b>${p2}</b> / 3위 <b>${p3}</b> / 4위 <b>${p4}</b><br>
      • <b>최종 우승 = 리그 점수 + 토너먼트 점수</b> (동점이면 토너먼트 순위)<br>
      • ~ 정오: 리그 1위가 4강 상대 지명 (안 고르면 4위와 대결). 지명 후 ~ 자정: 전 경기<br>
      • 자정까지 못 치른 경기는 리그 순위가 높은 쪽 부전승<br>
      • 리그 1위 혜택: 4강 <b>1승 선취</b>, 상대 지명권</p>
      <h4>■ 경기 방법 (파이널)</h4>
      <p>• 대진이 정해지면 배너에 <b>"내 경기 입장"</b> 버튼이 떠요. 둘 다 누르면 전용 방에서 만나요.<br>
      • 전용 방에서 끝난 판만 인정. 공동 1등은 무효, 재경기.<br>
      • 리그 때 쓰던 <b>같은 기기·브라우저</b>로 접속해야 본인으로 인식돼요.<br>
      • 우승자는 🏅 명예의 전당에 오르고 이름 옆에 배지가 붙어요.</p>
    </div>
    <div class="btnrow"><button class="btn primary" data-action="net-notice-close">확인</button></div>
  </div></div>`;
}

function eventTabHTML(st) {
  const now = Date.now();
  const over = now >= EVENT.end;
  const head = `<div class="evinfo">
    <p class="sheet-p">⏳ 리그 마감까지 <b class="evtimer">${formatRemain(EVENT.end - now)}</b><br>
    <small>${EVENT.startLabel} ~ ${EVENT.endLabel} <b>승수</b>로 리그 순위를 정해요. 상위 ${FINAL.slots}명이 🏆 파이널 진출!<br>
    ${EVENT.itemsOnly ? '<b>🎒 아이템전 방</b>에서 끝난 판만 집계돼요.<br>' : ''}
    모두 게임 중 <b>😝 메롱</b>을 한 판에 ${TONGUE_MAX}번, 현재 1위는 ${TONGUE_MAX + TONGUE_LEADER_BONUS}번 쓸 수 있어요.</small></p></div>`;
  const ev = leaguePoints(st.event || []);
  if (!ev.length) return `${head}<p class="sheet-p">아직 이벤트 기간에 끝난 대전이 없어요.</p>`;
  const crown = (r) => (r.rank === 1 && r.wins > 0 ? (over ? '🏆' : '👑') : r.rank);
  const rows = ev.map((r) => `<tr class="${r.pid === st.myPid ? 'me' : ''}${r.rank === 1 && r.wins > 0 ? ' win' : ''}"><td>${crown(r)}</td><td>${esc(r.name)}${r.pid === st.myPid ? ' (나)' : ''}</td><td>${r.wins}${r.preWins ? `<br><small class="halfnote">이전 ${r.preWins}→${r.preWins / 2}</small>` : ''}</td><td>${r.games}</td><td class="lpcell">${r.lp}${r.seed <= FINAL.slots ? ' 🏆' : ''}</td></tr>`).join('');
  return `${head}<table class="rank"><tr><th></th><th>이름</th><th>승</th><th>판</th><th>리그 점수</th></tr>${rows}</table>
    <p class="sheet-p"><small>🏆 = 파이널 진출권 (상위 ${FINAL.slots}명). 리그 점수 = ${FINAL.leagueMax} × 내 승수 ÷ 1위 승수.</small></p>
    <p class="sheet-p"><small>🔴 실시간 반영. 단독 1등만 승리로 쳐요. 승수가 같으면 공동 순위.</small></p>`;
}

// Champion badge next to a name (seat-based in a game, pid-based in lists).
const seatBadge = (ctrl, seat) => {
  const b = ctrl.mp && ctrl.mp.badges && ctrl.mp.badges[seat];
  return b ? `<span class="champbadge" title="이벤트 우승자">${b}</span>` : '';
};
const pidBadge = (badges, pid) => {
  const b = badges && badges.get && badges.get(pid);
  return b ? `<span class="champbadge" title="이벤트 우승자">${b}</span>` : '';
};

// Hall of fame: past event champions.
export function hallHTML(hall, myPid = '') {
  const cards = (hall || []).map((s) => {
    if (!s.champion) return `<div class="hallcard"><div class="halltitle">${s.title} <small>${s.sub}</small></div><p class="sheet-p">아직 우승자가 정해지지 않았어요.</p></div>`;
    const rows = s.table.map((r, i) => `<tr class="${i === 0 ? 'win' : ''} ${r.pid === myPid ? 'me' : ''}"><td>${i === 0 ? s.badge : i + 1}</td><td>${esc(r.name)}${r.pid === myPid ? ' (나)' : ''}</td><td>${r.lp}</td><td>${r.tp}</td><td class="lpcell">${r.total}</td></tr>`).join('');
    return `<div class="hallcard">
      <div class="halltitle">${s.title} <small>${s.sub}</small></div>
      <div class="hallchamp"><span class="hallcup">${s.badge}</span><b>${esc(s.champion.name)}</b></div>
      <p class="sheet-p">${s.period} · 리그 ${s.champion.lp}점 + 토너먼트 ${s.champion.tp}점 = <b>${s.champion.total}점</b></p>
      <table class="rank"><tr><th></th><th>이름</th><th>리그</th><th>토너</th><th>합계</th></tr>${rows}</table>
    </div>`;
  }).join('');
  return `<div class="overlay"><div class="panel netpanel">
    <div class="title">🏅 명예의 전당</div>
    ${hall ? cards || '<p class="sheet-p">아직 기록이 없어요.</p>' : '<p class="sheet-p">불러오는 중…</p>'}
    <p class="sheet-p"><small>우승자는 이름 옆에 배지가 붙어요 (대전 화면, 대기실, 전적).</small></p>
    <div class="btnrow"><button class="btn primary" data-action="net-hall-close">닫기</button></div>
  </div></div>`;
}

// Final tournament tab. st.final = finalState(...).
function finalTabHTML(st) {
  const fin = st.final;
  const now = Date.now();
  if (!fin) return '<p class="sheet-p">불러오는 중…</p>';
  const rules = '<p class="sheet-p"><button class="aibtn" data-action="net-notice">📢 규칙·일정 보기</button></p>';
  const seedLine = (s) => `${s.seed === 1 ? '👑' : ''}${esc(s.name)}${s.pid === st.myPid ? ' (나)' : ''}`;
  if (fin.phase === 'league') {
    const list = fin.seeds.length
      ? `<table class="rank"><tr><th>시드</th><th>이름</th><th>리그 점수</th></tr>${fin.seeds.map((s) => `<tr class="${s.pid === st.myPid ? 'me' : ''}"><td>${s.seed}</td><td>${seedLine(s)}</td><td class="lpcell">${s.lp}</td></tr>`).join('')}</table>`
      : '<p class="sheet-p">아직 기록이 없어요.</p>';
    return `<p class="sheet-p">리그 마감(<b>${EVENT.endLabel}</b>) 후 상위 ${FINAL.slots}명으로 시작해요.<br>
      ⏳ 리그 마감까지 <b class="evtimer">${formatRemain(EVENT.end - now)}</b><br><small>아래는 지금 순위 기준 진출권이에요.</small></p>${list}${rules}`;
  }
  if (fin.phase === 'none') return `<p class="sheet-p">리그에 참가한 사람이 ${FINAL.slots}명이 안 돼 토너먼트가 열리지 않아요.</p>${rules}`;
  if (fin.phase === 'pick') {
    const iLead = fin.seeds[0].pid === st.myPid;
    const picks = iLead
      ? `<p class="sheet-p"><b>👑 리그 1위 혜택: 4강 상대를 고르세요.</b><br><small>한 번 고르면 바꿀 수 없어요.</small></p>
        <div class="btnrow">${fin.seeds.slice(1).map((s) => `<button class="btn alt" data-action="net-final-pick" data-pid="${s.pid}" data-name="${esc(s.name)}">${s.seed}위 ${esc(s.name)}</button>`).join('')}</div>`
      : `<p class="sheet-p">👑 <b>${esc(fin.seeds[0].name)}</b>이(가) 4강 상대를 고르는 중이에요.</p>`;
    return `<p class="sheet-p">진출자: ${fin.seeds.map(seedLine).join(' · ')}<br>
      ⏳ 지명 마감까지 <b class="evtimer" data-end="${FINAL.pickBy}">${formatRemain(FINAL.pickBy - now)}</b> <small>(안 고르면 ${FINAL.slots}위와 대결)</small></p>${picks}${rules}`;
  }
  const mine = myOpenMatch(fin, st.myPid);
  const bracket = MATCH_KEYS.map((k) => fin.matches[k]
    ? matchLineHTML(fin.matches[k], st.myPid)
    : `<div class="finmatch wait"><span class="fm-label">${MATCH_LABEL[k]}</span><span class="fm-st">4강이 끝나면 열려요</span></div>`).join('');
  const rows = fin.table.map((r, i) => `<tr class="${r.pid === st.myPid ? 'me' : ''}${fin.champion && i === 0 ? ' win' : ''}"><td>${fin.champion && i === 0 ? '🏆' : i + 1}</td><td>${seedLine(r)}</td><td>${r.lp}</td><td>${r.place ? r.tp : '-'}</td><td class="lpcell">${r.total}</td></tr>`).join('');
  return `${fin.champion
    ? `<p class="sheet-p champline">🏆 최종 우승 <b>${esc(fin.champion.name)}</b> · ${fin.champion.total}점</p>`
    : `<p class="sheet-p">⏳ 경기 마감(자정)까지 <b class="evtimer" data-end="${FINAL.end}">${formatRemain(FINAL.end - now)}</b><br>
      <small>${fin.autoPick ? '지명이 없어 자동 대진이에요. ' : ''}1:1 전용 방에서 끝난 판만 인정. 공동 1등은 무효.</small></p>`}
    ${mine ? `<div class="btnrow"><button class="btn primary finenter" data-action="net-final-enter" data-key="${mine.key}">🏆 내 경기 입장 · ${mine.label}</button></div>` : ''}
    <div class="finbracket">${bracket}</div>
    <table class="rank"><tr><th></th><th>이름</th><th>리그</th><th>토너</th><th>합계</th></tr>${rows}</table>
    <p class="sheet-p"><small>토너 점수: 우승 ${FINAL.points[0]} / 준우승 ${FINAL.points[1]} / 3위 ${FINAL.points[2]} / 4위 ${FINAL.points[3]}. 합계 1위가 최종 우승.</small></p>${rules}`;
}

// Shown once when the overall winner is decided.
export function championHTML(fin) {
  const rows = fin.table.map((r, i) => `<tr class="${i === 0 ? 'win' : ''}"><td>${i === 0 ? '🏆' : i + 1}</td><td>${esc(r.name)}</td><td>${r.lp}</td><td>${r.tp}</td><td class="lpcell">${r.total}</td></tr>`).join('');
  return `<div class="overlay"><div class="panel champpanel">
    <div class="title big">🏆 최종 우승</div>
    <div class="champname">${esc(fin.champion.name)}</div>
    <p class="sheet-p">리그 ${fin.champion.lp}점 + 토너먼트 ${fin.champion.tp}점 = <b>${fin.champion.total}점</b></p>
    <table class="rank"><tr><th></th><th>이름</th><th>리그</th><th>토너</th><th>합계</th></tr>${rows}</table>
    <div class="btnrow"><button class="btn primary" data-action="net-champ-close">확인</button></div>
  </div></div>`;
}

// Friend stats (multiplayer). st: { loading, error, rows, duel, event, tab: 'event'|'all'|'duel', myPid }
export function friendStatsHTML(st) {
  const tab = ['duel', 'event', 'final'].includes(st.tab) ? st.tab : 'all';
  const fmt = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  let body;
  if (st.loading) body = '<p class="sheet-p">불러오는 중…</p>';
  else if (st.error) body = '<p class="sheet-p">전적을 불러오지 못했어요. 잠시 후 다시 시도해주세요.</p>';
  else if (tab === 'final') body = finalTabHTML(st);
  else if (tab === 'event') body = eventTabHTML(st);
  else if (tab === 'all') {
    if (!st.rows.length) body = '<p class="sheet-p">아직 기록된 대전이 없어요.<br><small>친구와 멀티 게임을 끝까지 하면 쌓여요.</small></p>';
    else {
      const rows = st.rows.map((r, i) => `<tr class="${r.pid === st.myPid ? 'me' : ''}"><td>${i + 1}</td><td>${pidBadge(st.badges, r.pid)}${esc(r.name)}${r.pid === st.myPid ? ' (나)' : ''}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.rate}%</td><td>${fmt(r.lastAt)}</td></tr>`).join('');
      body = `<table class="rank"><tr><th></th><th>이름</th><th>승</th><th>무</th><th>패</th><th>승률</th><th>최근</th></tr>${rows}</table>
      <p class="sheet-p"><small>단독 1등만 승리, 공동 1등은 무승부. AI 좌석과, 사람 1명 + AI만 있던 판은 제외.</small></p>`;
    }
  } else {
    const duel = st.duel || [];
    if (!duel.length) body = '<p class="sheet-p">아직 1:1 대결 기록이 없어요.<br><small>AI 없이 둘이서 끝까지 한 판이 쌓여요.</small></p>';
    else {
      const nm = (p) => `${esc(p.name)}${p.pid === st.myPid ? ' (나)' : ''}`;
      const rows = duel.map((r) => `<tr class="${r.a.pid === st.myPid ? 'me' : ''}"><td>${nm(r.a)}</td><td class="duelscore">${r.aWins} : ${r.draws} : ${r.bWins}</td><td>${nm(r.b)}</td><td>${fmt(r.lastAt)}</td></tr>`).join('');
      body = `<table class="rank"><tr><th>플레이어</th><th>승 : 무 : 승</th><th>상대</th><th>최근</th></tr>${rows}</table>
      <p class="sheet-p"><small>모든 1:1 대결 (AI 없이 둘이서 한 판만). 내가 낀 대결이 위에 나와요.</small></p>`;
    }
  }
  return `<div class="overlay"><div class="panel">
    <div class="title big">🏆 ${tab === 'duel' ? '듀얼 전적' : tab === 'event' ? '리그 순위' : tab === 'final' ? '파이널' : '친구 전적'}</div>
    <div class="aibtns statstabs"><button class="aibtn ${tab === 'final' ? 'sel' : ''}" data-action="net-stats-tab" data-tab="final">🏆 파이널</button>
    <button class="aibtn ${tab === 'event' ? 'sel' : ''}" data-action="net-stats-tab" data-tab="event">🎉 리그</button>
    <button class="aibtn ${tab === 'all' ? 'sel' : ''}" data-action="net-stats-tab" data-tab="all">전적</button>
    <button class="aibtn ${tab === 'duel' ? 'sel' : ''}" data-action="net-stats-tab" data-tab="duel">⚔ 듀얼</button></div>
    ${body}
    <div class="btnrow"><button class="btn ghost" data-action="net-stats-refresh">🔄 새로고침</button>
    <button class="btn primary" data-action="net-stats-close">닫기</button></div>
  </div></div>`;
}

export function netHelpHTML() {
  return `<div class="overlay"><div class="panel netpanel">
    <div class="title">📡 대전 방법</div>
    <div class="rules">
      <h4>■ 연결하기 (2~4인)</h4>
      <p>① 한 명이 <b>[방 만들기]</b>를 누르면 6자리 방 코드가 나와요.<br>
      ② 친구에게 코드를 알려주세요 (카톡, 문자 등).<br>
      ③ 친구는 <b>[참가하기]</b> → 코드 6자리 입력 → 연결 완료!<br>
      ④ 2~4명이 모이면 방장이 <b>[게임 시작]</b>을 눌러요.</p>
      <h4>■ 알아두면 좋아요</h4>
      <p>• 같은 와이파이가 아니어도 돼요. 인터넷만 되면 OK.<br>
      • 카톡 인앱 브라우저(팝업)보다 Safari·Chrome 앱에서 열면 안정적이에요.<br>
      • 실수로 나가도 10분 안에 같은 코드로 들어오면 이어서 할 수 있어요.<br>
      • 방장이 나가면 남은 사람 중 한 명이 방장을 이어받아 게임이 계속돼요. 나간 방장도 메뉴의 '최근 방 이어하기'로 자기 자리로 돌아올 수 있어요.<br>
      • 인원이 부족하면 남는 자리를 AI로 채울 수 있어요 (방장 로비에서 선택).<br>
      • 각자 자기 차례에만 둘 수 있어요.<br>
      • 진행 중인 게임은 목록에 <b>● 게임 중</b>으로 떠요. 탭하면 인원 제한 없이 관전할 수 있어요 (관전자는 둘 수 없고, 방장 화면 기준 실시간).</p>
    </div>
    <div class="btnrow"><button class="btn primary" data-action="net-help-close">닫기</button></div>
  </div></div>`;
}

export function netHTML(net, notice = '') {
  const roster = net.names.map((name, i) =>
    `<div class="roster-row">${i === 0 ? '👑' : '🎮'} ${pidBadge(net.badges, (net.pids || [])[i])}${esc(name)}${i === net.myIndex ? ' (나)' : ''}</div>`).join('');
  let body = '';
  switch (net.phase) {
    case 'menu': {
      const modeBtn = net.usePeer
        ? '<button class="btn ghost" data-action="net-manual">수동 연결 (서버 없이)</button>'
        : '<button class="btn ghost" data-action="net-peer">간편 연결로 돌아가기</button>';
      // Lobby: show room list
      const rooms = net.roomList || [];
      const roomHtml = rooms.length === 0
        ? '<p class="sheet-p">열린 방이 없어요. 방을 만들어보세요!</p>'
        : rooms.map((r) => (r.final && !r.started ? `
          <div class="roomitem finroom" ${(r.final.pids || []).includes(net.myPid) ? `data-action="net-final-enter" data-key="${esc(r.final.key)}"` : ''}>
            <div class="roomtitle">${esc(r.title)}</div>
            <div class="roommeta">${(r.final.pids || []).includes(net.myPid) ? '<b>내 경기 · 탭해서 입장</b>' : '참가자 전용 · 시작하면 관전할 수 있어요'}</div>
          </div>` : r.started ? `
          <div class="roomitem live" data-action="net-spectate" data-code="${esc(r.code)}">
            <div class="roomtitle"><span class="livetag">● ${r.final ? '🏆 토너먼트 경기 중' : '게임 중'}</span> ${r.items ? '<span class="itemtag">🎒</span> ' : ''}${esc(r.title)}</div>
            <div class="roommeta">👑 ${esc(r.hostName)} · ${r.playerCount}명 · 👀 ${r.spectators || 0}명 관전 · <b>탭해서 관전</b></div>
          </div>` : `
          <div class="roomitem" data-action="net-lobby-join" data-code="${esc(r.code)}">
            <div class="roomtitle">${r.items ? '<span class="itemtag">🎒 아이템전</span> ' : ''}${esc(r.title)}</div>
            <div class="roommeta">👑 ${esc(r.hostName)} · ${r.playerCount}/4명 · ⏱ ${Math.round((r.turnLimitMs || 45000) / 1000)}초</div>
          </div>`)).join('');
      body = `${finalBannerHTML(net.eventRows, net.finalState, net.myPid)}${eventBannerHTML(net.eventRows)}
        <p class="sheet-p">친구와 대전해요. 방을 골라 입장하세요. (2~4인)</p>
        <div class="roomlist">${roomHtml}</div>
        ${(() => { const rj = typeof net.peekRejoin === 'function' ? net.peekRejoin() : null;
          return rj ? `<div class="btnrow"><button class="btn alt" data-action="net-rejoin" data-code="${esc(rj.code)}">📲 최근 방 이어하기 <small>${esc(rj.code)}</small></button></div>` : ''; })()}
        <div class="btnrow"><button class="btn primary" data-action="net-host">방 만들기</button>
        <button class="btn ghost" data-action="net-lobby-refresh">🔄 새로고침</button></div>
        <div class="btnrow">${modeBtn}
        <button class="btn ghost" data-action="net-help">❓ 대전 방법</button></div>
        <div class="btnrow"><button class="btn alt" data-action="net-hall">🏅 명예의 전당</button>
        <button class="btn alt" data-action="net-notice">📢 이벤트 공지</button></div>
        <div class="btnrow"><button class="btn alt" data-action="net-stats">🏆 친구 전적</button>
        <button class="btn ghost" data-action="net-leave">닫기</button></div>`;
      break;
    }
    case 'hostname': {
      const tl = net.pendingTurnLimit || 45000;
      body = `<p class="sheet-p">대전에서 쓸 이름과 방 제목을 입력하세요.<br><small>이름은 다음부터 자동 입력돼요.</small></p>
        <input id="netname" class="netinput" maxlength="12" placeholder="이름" value="${esc(net.myName)}">
        <input id="nettitle" class="netinput" maxlength="20" placeholder="방 제목 (예: 초보 환영)" value="">
        <div class="airow"><span>⏱ 턴 시간제한</span><div class="aibtns">
          <button class="aibtn ${tl === 20000 ? 'sel' : ''}" data-action="net-timelimit" data-ms="20000">20초</button>
          <button class="aibtn ${tl === 45000 ? 'sel' : ''}" data-action="net-timelimit" data-ms="45000">45초</button>
        </div></div>
        <div class="airow"><span>🎒 아이템전 <small>(사람끼리만, 2차 이벤트 집계)</small></span><div class="aibtns">
          <button class="aibtn ${net.pendingItems ? 'sel' : ''}" data-action="net-items" data-on="1">켜기</button>
          <button class="aibtn ${net.pendingItems ? '' : 'sel'}" data-action="net-items" data-on="0">끄기</button>
        </div></div>
        <div class="btnrow"><button class="btn primary" data-action="net-host-create">방 만들기</button>
        <button class="btn ghost" data-action="net-menu">뒤로</button></div>`;
      break;
    }
    case 'busy':
      body = `<p class="sheet-p">연결 중이에요...</p>
        <div class="btnrow"><button class="btn ghost" data-action="net-cancel-join">취소</button></div>`;
      break;
    case 'hostoffer':
      body = `${roster ? `<div class="roster">${roster}</div>` : ''}
        <p class="sheet-p">이 코드를 친구에게 보내주세요 (카톡 복붙).</p>
        <textarea class="netcode" readonly id="netoffer">${net.offerCode}</textarea>
        <div class="btnrow"><button class="btn alt" data-action="net-copy" data-from="netoffer">📋 복사</button></div>
        <p class="sheet-p">친구가 준 코드를 아래에 붙여넣고 연결하세요.</p>
        <textarea class="netcode" id="netanswer" placeholder="친구의 코드 붙여넣기"></textarea>
        <div class="btnrow"><button class="btn primary" data-action="net-host-accept">연결하기</button>
        ${net.names.length > 1 ? '<button class="btn alt" data-action="net-host-lobby">로비로</button>' : ''}
        <button class="btn ghost" data-action="net-leave">나가기</button></div>`;
      break;
    case 'hostlobby': {
      const codeHtml = net.usePeer && net.shortCode
        ? `<div class="shortcode"><span>방 코드</span><b>${esc(net.shortCode)}</b></div>
           <p class="sheet-p">친구에게 이 6자리 코드를 알려주세요.</p>`
        : '';
      const maxAi = Math.max(0, 4 - net.names.length);
      const aiBtns = [0, 1, 2, 3].filter((n) => n <= maxAi).map((n) =>
        `<button class="aibtn ${net.aiCount === n ? 'sel' : ''}" data-action="net-ai" data-n="${n}">${n === 0 ? '없음' : n + '명'}</button>`).join('');
      const total = net.names.length + net.aiCount;
      const finKey = finalKeyOf(net.shortCode);
      body = `${finKey ? `<p class="sheet-p finlobby">🏆 <b>${MATCH_LABEL[finKey]}</b><br><small>상대가 "내 경기 입장"을 누르면 들어와요. 둘이 모이면 시작하세요.</small></p>` : codeHtml}<div class="roster">${roster}</div>
        <p class="sheet-p">⏱ 턴 시간제한: ${Math.round((net.turnLimitMs || 45000) / 1000)}초</p>
        ${net.items ? '<p class="sheet-p itemroom">🎒 <b>아이템전</b> · 시작할 때 아이템 2개씩 · AI 없음</p>' : ''}
        ${maxAi > 0 && !finKey && !net.items ? `<div class="airow"><span>🤖 남는 자리 AI로 채우기 <small>(어려움)</small></span><div class="aibtns">${aiBtns}</div></div>` : ''}
        <p class="sheet-p">${net.names.length}명${net.aiCount ? ` + AI ${net.aiCount}명` : ''} (총 ${total}인)</p>
        <div class="btnrow">
        ${!net.usePeer && net.names.length < 4 ? '<button class="btn alt" data-action="net-host-invite">➕ 게스트 초대</button>' : ''}
        <button class="btn primary" data-action="net-host-start" ${total < 2 || (finKey && net.names.length !== 2) ? 'disabled' : ''}>게임 시작</button>
        <button class="btn ghost" data-action="net-leave">나가기</button></div>`;
      break;
    }
    case 'guestname':
      body = `<p class="sheet-p">대전에서 쓸 이름을 입력하세요.<br><small>한 번 정하면 다음부터 자동 입력돼요.</small></p>
        <input id="netname" class="netinput" maxlength="12" placeholder="이름" value="${esc(net.myName)}">
        <div class="btnrow"><button class="btn primary" data-action="net-guest-next">다음</button>
        <button class="btn ghost" data-action="net-menu">뒤로</button></div>`;
      break;
    case 'guestjoin':
      // Lobby mode: join directly from room list. Kept as fallback.
      body = `<p class="sheet-p">로비에서 방을 골라 입장하세요.</p>
        <div class="btnrow"><button class="btn primary" data-action="net-menu">로비로</button></div>`;
      break;
    case 'guestanswer':
      body = `<p class="sheet-p">이 코드를 방장에게 보내주세요.<br>방장이 입력하면 자동으로 연결돼요.</p>
        <textarea class="netcode" readonly id="netanswer2">${net.answerCode}</textarea>
        <div class="btnrow"><button class="btn alt" data-action="net-copy" data-from="netanswer2">📋 복사</button>
        <button class="btn ghost" data-action="net-leave">나가기</button></div>`;
      break;
    case 'guestlobby':
      body = `<div class="roster">${roster}</div>
        <p class="sheet-p">방장이 게임을 시작하기를 기다리는 중...</p>
        <div class="btnrow"><button class="btn ghost" data-action="net-leave">나가기</button></div>`;
      break;
    default:
      body = '';
  }
  return `<div class="overlay"><div class="panel netpanel">
    <div class="title">📡 대전 <small>멀티플레이</small></div>
    ${notice ? `<p class="sheet-p warn">${esc(notice)}</p>` : ''}
    ${body}
  </div></div>`;
}
