// Arena: PvP duels 1×1 (The Tale game/pvp + actions/meta_actions.ArenaPvP1x1 + actions/pvp.PvPData), BSD-3-Clause.
// Pure TypeScript, no I/O: api/arena.ts loads the shared arena row, calls arenaRequest(), saves it back.
//
// How it follows The Tale:
// - matchmaking: a Keeper calls his hero to the arena (a public battle request), another Keeper accepts a request
//   of his choice, or fights a bot («бой с существом»: a hero of the same level with random archetype,
//   abilities, equipment and companion, see engine.arenaBot);
// - both heroes fight with full health; a turn every TURN_DELTA (10 s); each turn the side with higher
//   «effectiveness» gains «advantage» (PVP_MAX_ADVANTAGE_STEP × difference share), advantage > 0 raises damage by
//   up to DAMAGE_PVP_ADVANTAGE_MODIFIER, advantage above PVP_ADVANTAGE_BARIER turns the next hit into a strike
//   of DAMAGE_PVP_FULL_ADVANTAGE_STRIKE_MODIFIER × basic damage and resets both advantages;
// - every turn energy grows by energy speed, effectiveness fades by PVP_EFFECTIVENESS_EXTINCTION_FRACTION;
// - the Keeper spends all energy on one of three abilities: Лёд (+1 energy speed), Кровь (+effectiveness),
//   Пламя (−1 enemy energy speed); the chance of success and the effect use the same formulas as pvp/abilities.py;
//   a bot uses abilities with random priorities and a random chance (get_bot_pvp_properties);
// - a duel counts for statistics and rating only between two players whose levels differ by ≤ MAX_RATING_LEVEL_DELTA.
// Adaptations: no background worker — the battle is caught up turn by turn whenever anyone opens the arena;
// a duel longer than MAX_TURNS ends by the share of health left; the duel does not touch the hero's real health.
import { BALANCE } from "./tale.js";
import { ABILITIES, addChronicle, arenaBot, duelStats, type DuelStats, type Effects, type HeroState } from "./engine.js";
import { raceTitle, RACE_INFO } from "./setting.js";
import { ARENA_CONFLICT_DAMAGE_BONUS, inConflict } from "./race_relations.js";

const B = BALANCE;
export const TURN_SEC = B.TURN_DELTA; // 10 s
export const MAX_RATING_LEVEL_DELTA = 4; // pvp/conf.py
/** heroes/conf.py MIN_PVP_BATTLES = 25; a smaller world needs a lower bar for the victories board */
export const MIN_PVP_BATTLES = 10;
export const REQUEST_TTL_MS = 30 * 60_000;
export const MAX_TURNS = 360; // one hour of turns
export const SHOW_FINISHED_MS = 10 * 60_000;
export const INBOX_TTL_MS = 14 * 24 * 3600_000;
const LOG_LIMIT = 80;
const RECENT_LIMIT = 20;
const SAY_MAX = 120;

export type PvpAbility = "ice" | "blood" | "flame";
export const PVP_ABILITIES: Record<PvpAbility, { name: string; desc: string }> = {
  ice: { name: "Лёд", desc: "Сосредоточиться и ускорить прирост энергии на 1. Чем дольше копилась энергия, тем вернее успех." },
  blood: { name: "Кровь", desc: "Усилить связь с героем и поднять его эффективность. Чем больше энергии, тем сильнее эффект, но тем чаще срыв." },
  flame: { name: "Пламя", desc: "Сбить сосредоточенность противника: его прирост энергии падает на 1 (не ниже 1). Чем дольше копилась энергия, тем вернее успех." },
};
/** pvp/abilities.py: probability of success */
export function abilityChance(type: PvpAbility, energy: number, speed: number): number {
  if (type === "blood") return Math.max(0.01, (100 - energy) / 100);
  return Math.min(1, (energy * 10) / 100 / speed);
}

export interface PvP { advantage: number; effectiveness: number; energy: number; speed: number }
export interface Fighter extends DuelStats {
  /** salted hash of the account (as in politics.ts); "" for a bot */
  key: string;
  hp: number; fx: Effects; pvp: PvP;
  /** The Tale BattleContext.pvp_advantage_strike_damage */
  strikeDmg: number;
  bot?: { priorities: Record<PvpAbility, number>; chance: number };
}
export interface LogLine { t: number; text: string; side?: 0 | 1 }
export type Outcome = "win" | "loss" | "draw";
export interface Battle {
  id: number; started: number; last: number; turn: number;
  a: Fighter; b: Fighter;
  rated: boolean;
  state: "running" | "done";
  /** winner side, -1 for a draw */
  winner?: -1 | 0 | 1; finished?: number;
  log: LogLine[];
}
export interface BattleRequest { id: number; key: string; at: number; hero: DuelStats }
export interface ArenaStat { name: string; level: number; battles: number; wins: number; draws: number; last: number }
export interface ArenaResult { id: number; t: number; enemy: string; enemyLevel: number; outcome: Outcome; rated: boolean; bot: boolean }
export interface Recent { t: number; a: string; b: string; winner: -1 | 0 | 1; rated: boolean; bot: boolean; turns: number }
export interface ArenaState {
  v: 1; seq: number;
  requests: BattleRequest[];
  battles: Battle[];
  recent: Recent[];
  /** rated duels per player key (The Tale statistics + ratings) */
  stats: Record<string, ArenaStat>;
  /** results for heroes; the hero picks up those with id > stats.pvpLast (see game.ts) */
  inbox: Record<string, ArenaResult[]>;
}

export const emptyArena = (): ArenaState => ({ v: 1, seq: 0, requests: [], battles: [], recent: [], stats: {}, inbox: {} });

let rnd = () => Math.random();
/** tests: make battles reproducible */
export function setArenaRandom(fn: () => number) { rnd = fn; }
const lvlParam = (arr: any, lvl: number, def: any = 0): any => (Array.isArray(arr) ? arr[Math.min(arr.length, Math.max(1, lvl)) - 1] : def);
const emptyFx = (): Effects => ({ rage: [], miss: [], init: [], dot: [], stun: 0 });
const newPvp = (): PvP => ({ advantage: 0, effectiveness: B.PVP_EFFECTIVENESS_INITIAL, energy: 0, speed: 1 });
const g = (f: Fighter, m: string, w: string) => (f.gender === "f" ? w : m);

function botProperties(): Fighter["bot"] {
  const p = { ice: 0.1 + rnd() * 0.9, blood: 0.1 + rnd() * 0.9, flame: 0.1 + rnd() * 0.9 };
  const sum = p.ice + p.blood + p.flame;
  return { priorities: { ice: p.ice / sum, blood: p.blood / sum, flame: p.flame / sum }, chance: 0.1 + rnd() * 0.23 };
}
function fighter(key: string, s: DuelStats, bot = false): Fighter {
  return { ...s, key, hp: s.maxHp, fx: emptyFx(), pvp: newPvp(), strikeDmg: s.atk * B.DAMAGE_PVP_FULL_ADVANTAGE_STRIKE_MODIFIER, ...(bot ? { bot: botProperties() } : {}) };
}
const ratedPair = (a: Fighter, b: Fighter) => !a.bot && !b.bot && Math.abs(a.level - b.level) <= MAX_RATING_LEVEL_DELTA;
function say(b: Battle, t: number, text: string, side?: 0 | 1) {
  b.log.push(side === undefined ? { t, text } : { t, text, side });
  if (b.log.length > LOG_LIMIT) b.log.splice(0, b.log.length - LOG_LIMIT);
}

export function startBattle(w: ArenaState, a: Fighter, b: Fighter, now: number): Battle {
  const battle: Battle = { id: ++w.seq, started: now, last: now, turn: 0, a, b, rated: ratedPair(a, b), state: "running", log: [] };
  say(battle, now, `Ворота арены распахиваются: ${a.name} (ур. ${a.level}) против ${b.name} (ур. ${b.level}).`
    + (battle.rated ? "" : " Этот бой не попадёт в рейтинг."));
  for (const [x, y] of [[a, b], [b, a]] as const) if (inConflict(x.race, y.race))
    say(battle, now, `${x.name} помнит старую вражду: ${RACE_INFO[x.race]?.many} против ${RACE_INFO[y.race]?.many}. Удары будут чуть злее, справка о вражде приложена к протоколу.`);
  w.battles.push(battle);
  return battle;
}

// ---------- battle turn (meta_actions.ArenaPvP1x1.process_battle_running) ----------
type Side = { f: Fighter; i: 0 | 1 };
function strike(b: Battle, t: number, att: Side, def: Side, mult: number): number {
  const A = att.f, D = def.f;
  let dmg = A.atk * mult;
  // open conflict of the attacker's people with the defender's (directional, api/_lib/race_relations.ts)
  if (inConflict(A.race, D.race)) dmg *= 1 + ARENA_CONFLICT_DAMAGE_BONUS;
  if (A.fx.rage.length) dmg *= A.fx.rage.shift()!;
  if (A.abilities.BERSERK) dmg *= 1 + lvlParam(ABILITIES.BERSERK.params.MAXIMUM_BONUS, A.abilities.BERSERK) * (1 - A.hp / A.maxHp);
  if (A.abilities.CRITICAL_HIT && rnd() < lvlParam(ABILITIES.CRITICAL_HIT.params.CRITICAL_CHANCE, A.abilities.CRITICAL_HIT)) {
    dmg *= B.DAMAGE_CRIT_MULTIPLIER;
    say(b, t, `${A.name}: критический удар!`, att.i);
  }
  // BattleContext.modify_outcoming_damage: full advantage replaces the damage with a crushing strike
  let crushing = false;
  if (A.pvp.advantage > B.PVP_ADVANTAGE_BARIER) { dmg = A.strikeDmg; crushing = true; }
  else if (A.pvp.advantage > 0) dmg *= 1 + A.pvp.advantage * B.DAMAGE_PVP_ADVANTAGE_MODIFIER;
  dmg *= 1 + (rnd() * 2 - 1) * B.DAMAGE_DELTA;
  if (crushing) {
    A.pvp.advantage = 0; D.pvp.advantage = 0;
    say(b, t, `${A.name} ${g(A, "поймал", "поймала")} момент и наносит сокрушительный удар!`, att.i);
  }
  if (A.fx.miss.length && rnd() < A.fx.miss.shift()!) { say(b, t, `${A.name} промахивается.`, att.i); return 0; }
  if (D.abilities.NINJA && rnd() < lvlParam(ABILITIES.NINJA.params.MISS_PROBABILITY, D.abilities.NINJA)) {
    say(b, t, `${D.name} уходит из-под удара.`, def.i); return 0;
  }
  if (D.companion && rnd() < D.companion.block) { say(b, t, `${D.companion.name} закрывает собой ${D.name}.`, def.i); return 0; }
  const real = Math.max(1, Math.round(dmg));
  D.hp -= real;
  return real;
}
function useAbility(b: Battle, t: number, id: string, att: Side, def: Side, actor = att.f.name) {
  const a = ABILITIES[id] ?? ABILITIES.HIT;
  const l = att.f.abilities[id] || 1;
  const p = a.params ?? {};
  const A = att.f, D = def.f;
  switch (id) {
    case "STRONG_HIT": { const d = strike(b, t, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 1)); say(b, t, `${actor}: «${a.name}», ${d} урона.`, att.i); break; }
    case "INSANE_STRIKE": {
      const d = strike(b, t, att, def, lvlParam(p.DEFENDER_DAMAGE_MODIFIER, l, 1.5));
      const self = Math.round(A.atk * (p.ATTACKER_DAMAGE_MODIFIER || 0.33)); A.hp -= self;
      say(b, t, `${actor}: «${a.name}», ${d} урона врагу и ${self} себе.`, att.i); break;
    }
    case "MAGIC_MUSHROOM": A.fx.rage = [...lvlParam(p.DAMAGE_FACTORS, l, [1.5])]; say(b, t, `${actor} впадает в ярость.`, att.i); break;
    case "SIDESTEP": D.fx.miss = [...lvlParam(p.MISS_PROBABILITIES, l, [1])]; say(b, t, `${actor} сбивает противника с толку.`, att.i); break;
    case "RUN_UP_PUSH": {
      const d = strike(b, t, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 0.5));
      const [lo, hi] = lvlParam(p.STUN_LENGTH, l, [1, 1.5]);
      D.fx.stun = Math.round(lo + rnd() * (hi - lo));
      say(b, t, `${actor} ошеломляет противника (${d} урона).`, att.i); break;
    }
    case "REGENERATION": { const x = Math.round(A.maxHp * lvlParam(p.RESTORED_PERCENT, l, 0.2)); A.hp = Math.min(A.maxHp, A.hp + x); say(b, t, `${actor} восстанавливает ${x} здоровья.`, att.i); break; }
    case "FIREBALL": {
      const d = strike(b, t, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 1.5));
      D.fx.dot = lvlParam(p.PERIODIC_DAMAGE_MODIFIERS, l, [0.2]).map((m: number) => m * A.atk);
      say(b, t, `${actor}: огненный взрыв, ${d} урона, противник горит.`, att.i); break;
    }
    case "POISON_CLOUD": D.fx.dot = lvlParam(p.PERIODIC_DAMAGE_MODIFIERS, l, [0.5]).map((m: number) => m * A.atk); say(b, t, `${actor} отравляет противника.`, att.i); break;
    case "VAMPIRE_STRIKE": {
      const d = strike(b, t, att, def, lvlParam(p.DAMAGE_FRACTION, l, 1));
      const x = Math.round(d * lvlParam(p.HEAL_FRACTION, l, 0.5)); A.hp = Math.min(A.maxHp, A.hp + x);
      say(b, t, `${actor} пьёт силы врага: ${d} урона, +${x} здоровья.`, att.i); break;
    }
    case "FREEZING": D.fx.init = [...lvlParam(p.INITIATIVE_MODIFIERS, l, [0.5])]; say(b, t, `${actor} замедляет противника.`, att.i); break;
    case "SPEEDUP": A.fx.init = [...lvlParam(p.INITIATIVE_MODIFIERS, l, [2])]; say(b, t, `${actor} ускоряется.`, att.i); break;
    default: { const d = strike(b, t, att, def, 1); if (d) say(b, t, `${actor} бьёт: ${d} урона.`, att.i); }
  }
}
function chooseActive(abs: Record<string, number>): string {
  const ids = Object.keys(abs).filter((id) => ABILITIES[id]?.type === "BATTLE" && ABILITIES[id].active);
  let total = 0;
  const ws = ids.map((id) => { const x = lvlParam(ABILITIES[id].priority, abs[id], 10); total += x; return x; });
  let r = rnd() * total;
  for (let i = 0; i < ids.length; i++) { r -= ws[i]; if (r <= 0) return ids[i]; }
  return "HIT";
}
function survives(b: Battle, t: number, s: Side) {
  const f = s.f;
  if (f.hp > 0) return true;
  if (f.abilities.LAST_CHANCE && rnd() < lvlParam(ABILITIES.LAST_CHANCE.params.PROBABILITIES, f.abilities.LAST_CHANCE)) {
    f.hp = 1; say(b, t, `${f.name} чудом остаётся на ногах!`, s.i); return true;
  }
  return false;
}
function act(b: Battle, t: number, att: Side, def: Side) {
  if (att.f.fx.stun > 0) { att.f.fx.stun -= 1; say(b, t, `${att.f.name} приходит в себя.`, att.i); return; }
  useAbility(b, t, chooseActive(att.f.abilities), att, def);
}
/** battle.make_turn for two heroes (same order rules as the hero vs monster turn in engine.ts) */
function makeTurn(b: Battle, t: number) {
  const A: Side = { f: b.a, i: 0 }, D: Side = { f: b.b, i: 1 };
  const ia = A.f.init * (A.f.fx.init.length ? A.f.fx.init.shift()! : 1);
  const ib = D.f.init * (D.f.fx.init.length ? D.f.fx.init.shift()! : 1);
  const order: [Side, Side][] = rnd() < ia / (ia + ib) ? [[A, D], [D, A]] : [[D, A], [A, D]];
  if (ia > ib * 1.2 && rnd() < ia / ib - 1) order.push([A, D]);
  if (ib > ia * 1.2 && rnd() < ib / ia - 1) order.push([D, A]);
  for (const [s, o] of [[A, D], [D, A]] as [Side, Side][]) {
    const c = s.f.companion;
    if (c && rnd() < c.strike) useAbility(b, t, c.ability, s, o, c.name);
  }
  for (const [s, o] of order) {
    if (s.f.hp <= 0 || o.f.hp <= 0) break;
    act(b, t, s, o);
    survives(b, t, o); survives(b, t, s);
  }
  for (const s of [A, D]) if (s.f.fx.dot.length && s.f.hp > 0) {
    const x = Math.max(1, Math.round(s.f.fx.dot.shift()!));
    s.f.hp -= x; say(b, t, `${s.f.name} теряет ${x} здоровья от огня или яда.`, s.i);
    survives(b, t, s);
  }
}

/** pvp/abilities.py BasePvPAbility.use */
export function usePvpAbility(b: Battle, side: 0 | 1, type: PvpAbility, t: number): string | null {
  const me = side === 0 ? b.a : b.b, enemy = side === 0 ? b.b : b.a;
  if (b.state !== "running") return "Бой уже закончен";
  if (!PVP_ABILITIES[type]) return "Неизвестная способность";
  if (me.pvp.energy <= 0) return "Недостаточно энергии";
  const name = PVP_ABILITIES[type].name;
  if (rnd() >= abilityChance(type, me.pvp.energy, me.pvp.speed)) {
    me.pvp.energy = 0;
    say(b, t, `Хранитель ${me.name} пытается применить «${name}», но сила рассеивается впустую.`, side);
    return null;
  }
  if (type === "ice") { me.pvp.speed += 1; say(b, t, `Хранитель ${me.name} применяет «${name}»: энергия копится быстрее (${me.pvp.speed} за ход).`, side); }
  else if (type === "flame") {
    if (enemy.pvp.speed > 1) enemy.pvp.speed -= 1;
    say(b, t, `Хранитель ${me.name} применяет «${name}»: прирост энергии противника падает до ${enemy.pvp.speed}.`, side);
  } else {
    // expected value = effect × probability ⇒ effect = expected / probability, × «turns number» (≈ energy)
    const delta = Math.round(B.PVP_EFFECTIVENESS_STEP * (me.pvp.energy / abilityChance("blood", me.pvp.energy, me.pvp.speed)));
    me.pvp.effectiveness += delta;
    say(b, t, `Хранитель ${me.name} применяет «${name}»: эффективность +${delta}.`, side);
  }
  me.pvp.energy = 0;
  return null;
}
function botActs(b: Battle, side: 0 | 1, t: number) {
  const me = side === 0 ? b.a : b.b, enemy = side === 0 ? b.b : b.a;
  if (!me.bot || me.pvp.energy <= 0 || rnd() > me.bot.chance) return;
  let r = rnd(), type: PvpAbility = "ice";
  for (const k of ["ice", "blood", "flame"] as PvpAbility[]) { r -= me.bot.priorities[k]; type = k; if (r <= 0) break; }
  if (type === "flame" && enemy.pvp.speed === 1) return;
  usePvpAbility(b, side, type, t);
}

function turn(w: ArenaState, b: Battle, t: number) {
  b.turn += 1;
  const effA = b.a.pvp.effectiveness, effB = b.b.pvp.effectiveness;
  botActs(b, 0, t); botActs(b, 1, t);
  const max = Math.max(effA, effB);
  const delta = B.PVP_MAX_ADVANTAGE_STEP * (max < 0.01 ? 0 : (effA - effB) / max);
  b.a.pvp.advantage = Math.max(-1, Math.min(1, b.a.pvp.advantage + delta));
  b.b.pvp.advantage = Math.max(-1, Math.min(1, b.b.pvp.advantage - delta));
  if (b.a.hp > 0 && b.b.hp > 0) makeTurn(b, t);
  for (const f of [b.a, b.b]) {
    f.pvp.energy += f.pvp.speed;
    f.pvp.effectiveness -= f.pvp.effectiveness * B.PVP_EFFECTIVENESS_EXTINCTION_FRACTION;
  }
  if (b.a.hp <= 0 || b.b.hp <= 0) {
    finish(w, b, t, b.a.hp <= 0 && b.b.hp <= 0 ? -1 : b.a.hp <= 0 ? 1 : 0);
  } else if (b.turn >= MAX_TURNS) {
    const fa = b.a.hp / b.a.maxHp, fb = b.b.hp / b.b.maxHp;
    say(b, t, "Распорядитель арены останавливает затянувшийся бой и судит по ранам.");
    finish(w, b, t, Math.abs(fa - fb) < 0.01 ? -1 : fa > fb ? 0 : 1);
  }
}

/** process_battle_ending: result, statistics (only for rated duels), results for both heroes */
function finish(w: ArenaState, b: Battle, t: number, winner: -1 | 0 | 1) {
  b.state = "done"; b.winner = winner; b.finished = t;
  if (winner === -1) say(b, t, `Оба бойца падают одновременно. Ничья!`);
  else {
    const win = winner === 0 ? b.a : b.b, lose = winner === 0 ? b.b : b.a;
    say(b, t, `${lose.name} ${g(lose, "повержен", "повержена")}. Победа за ${win.name}!`);
  }
  const both: [Fighter, Fighter, Outcome][] = [
    [b.a, b.b, winner === -1 ? "draw" : winner === 0 ? "win" : "loss"],
    [b.b, b.a, winner === -1 ? "draw" : winner === 1 ? "win" : "loss"],
  ];
  for (const [me, enemy, outcome] of both) {
    if (!me.key) continue;
    if (b.rated) {
      const s = (w.stats[me.key] ??= { name: me.name, level: me.level, battles: 0, wins: 0, draws: 0, last: t });
      s.name = me.name; s.level = me.level; s.last = t; s.battles += 1;
      if (outcome === "win") s.wins += 1; else if (outcome === "draw") s.draws += 1;
    }
    (w.inbox[me.key] ??= []).push({ id: b.id, t, enemy: enemy.name, enemyLevel: enemy.level, outcome, rated: b.rated, bot: !!enemy.bot });
  }
  w.recent.unshift({ t, a: b.a.name, b: b.b.name, winner, rated: b.rated, bot: !!(b.a.bot || b.b.bot), turns: b.turn });
  w.recent.length = Math.min(w.recent.length, RECENT_LIMIT);
}

/** Catch up every running battle to `now`, drop stale requests and old finished battles. Returns true if anything changed. */
export function syncArena(w: ArenaState, now: number): boolean {
  let changed = false;
  for (const b of w.battles) {
    while (b.state === "running" && now - b.last >= TURN_SEC * 1000) {
      b.last += TURN_SEC * 1000;
      turn(w, b, b.last);
      changed = true;
    }
  }
  const keepB = w.battles.filter((b) => b.state === "running" || now - (b.finished ?? now) < SHOW_FINISHED_MS);
  const keepR = w.requests.filter((r) => now - r.at < REQUEST_TTL_MS);
  if (keepB.length !== w.battles.length || keepR.length !== w.requests.length) changed = true;
  w.battles = keepB; w.requests = keepR;
  for (const k of Object.keys(w.inbox)) {
    const list = w.inbox[k].filter((r) => now - r.t < INBOX_TTL_MS);
    if (list.length !== w.inbox[k].length) { changed = true; if (list.length) w.inbox[k] = list; else delete w.inbox[k]; }
  }
  return changed;
}

export const battleOf = (w: ArenaState, key: string) => w.battles.find((b) => b.state === "running" && (b.a.key === key || b.b.key === key));
const lastBattleOf = (w: ArenaState, key: string) => [...w.battles].reverse().find((b) => b.a.key === key || b.b.key === key);

export interface ArenaReply { error?: string; changed: boolean }
/**
 * Player requests (pvp/views.py): call (call-to-arena), leave (leave-arena), accept (accept-arena-battle),
 * bot (create-arena-bot-battle), ability (use-ability), say (say). Call syncArena first.
 */
export function arenaRequest(w: ArenaState, key: string, hero: HeroState | null, body: Record<string, any>, now: number): ArenaReply {
  const op = String(body.op || "info");
  if (op === "info") return { changed: false };
  if (!hero && (op === "call" || op === "accept" || op === "bot")) return { error: "Сначала создай героя", changed: false };
  const mine = battleOf(w, key);
  const myReq = w.requests.find((r) => r.key === key);
  switch (op) {
    case "call": {
      if (mine) return { error: "Герой уже сражается", changed: false };
      if (myReq) { myReq.at = now; myReq.hero = duelStats(hero!); return { changed: true }; }
      w.requests.push({ id: ++w.seq, key, at: now, hero: duelStats(hero!) });
      return { changed: true };
    }
    case "leave": {
      if (!myReq) return { error: "Вызова нет", changed: false };
      w.requests = w.requests.filter((r) => r !== myReq);
      return { changed: true };
    }
    case "accept": {
      if (mine) return { error: "Герой уже сражается", changed: false };
      const req = w.requests.find((r) => r.id === Number(body.id));
      if (!req) return { error: "Хранитель отозвал свой вызов", changed: false };
      if (req.key === key) return { error: "Нельзя принять собственный вызов", changed: false };
      if (battleOf(w, req.key)) return { error: "Хранитель уже вступил в бой", changed: false };
      w.requests = w.requests.filter((r) => r !== req && r.key !== key);
      startBattle(w, fighter(req.key, req.hero), fighter(key, duelStats(hero!)), now);
      return { changed: true };
    }
    case "bot": {
      if (mine) return { error: "Герой уже сражается", changed: false };
      const bot = arenaBot("Янтарный двойник", hero!.level, now);
      bot.diary = []; bot.chronicle = [];
      w.requests = w.requests.filter((r) => r.key !== key);
      startBattle(w, fighter("", duelStats(bot), true), fighter(key, duelStats(hero!)), now);
      return { changed: true };
    }
    case "ability": {
      if (!mine) return { error: "Герой сейчас не сражается", changed: false };
      const err = usePvpAbility(mine, mine.a.key === key ? 0 : 1, String(body.ability) as PvpAbility, now);
      return { error: err ?? undefined, changed: !err };
    }
    case "say": {
      const b = mine ?? lastBattleOf(w, key);
      if (!b) return { error: "Сказать некому", changed: false };
      const text = String(body.text || "").replace(/\s+/g, " ").trim().slice(0, SAY_MAX);
      if (!text) return { error: "Пустое сообщение", changed: false };
      say(b, now, `${b.a.key === key ? b.a.name : b.b.name}: «${text}»`, b.a.key === key ? 0 : 1);
      return { changed: true };
    }
  }
  return { error: "Неизвестное действие", changed: false };
}

// ---------- what the client sees (keys of other players never leave the server) ----------
export interface FighterView extends Omit<Fighter, "key" | "bot" | "fx" | "strikeDmg"> {
  bot: boolean; chances: Record<PvpAbility, number>; raceName: string;
}
export interface BattleView extends Omit<Battle, "a" | "b"> { a: FighterView; b: FighterView; me: -1 | 0 | 1 }
export interface ArenaView {
  requests: { id: number; at: number; mine: boolean; name: string; level: number; race: string; gender: string; rated: boolean }[];
  battles: BattleView[];
  myBattle: BattleView | null;
  recent: Recent[];
  top: (ArenaStat & { mine: boolean })[];
  me: ArenaStat | null;
  turnSec: number; minBattles: number; maxLevelDelta: number;
}
function fighterView(f: Fighter): FighterView {
  const { key: _k, bot, fx: _fx, strikeDmg: _s, ...rest } = f;
  const chances = Object.fromEntries((Object.keys(PVP_ABILITIES) as PvpAbility[]).map((k) => [k, abilityChance(k, f.pvp.energy, f.pvp.speed)])) as Record<PvpAbility, number>;
  return { ...rest, hp: Math.max(0, f.hp), bot: !!bot, chances, raceName: bot ? "двойник" : raceTitle(f.race, f.gender) };
}
function battleView(b: Battle, key: string): BattleView {
  const me = key && b.a.key === key ? 0 : key && b.b.key === key ? 1 : -1;
  return { ...b, a: fighterView(b.a), b: fighterView(b.b), me, log: me === -1 ? b.log.slice(-12) : b.log };
}
export function arenaView(w: ArenaState, key: string, level = 0): ArenaView {
  const mine = lastBattleOf(w, key);
  const top = Object.entries(w.stats)
    .filter(([, s]) => s.battles > 0)
    .map(([k, s]) => ({ ...s, mine: k === key }))
    .sort((x, y) => {
      const rx = x.battles >= MIN_PVP_BATTLES ? x.wins / x.battles : -1, ry = y.battles >= MIN_PVP_BATTLES ? y.wins / y.battles : -1;
      return ry - rx || y.wins - x.wins || y.battles - x.battles;
    })
    .slice(0, 30);
  return {
    requests: w.requests.map((r) => ({ id: r.id, at: r.at, mine: r.key === key, name: r.hero.name, level: r.hero.level, race: raceTitle(r.hero.race, r.hero.gender),
      gender: r.hero.gender, rated: !!level && Math.abs(level - r.hero.level) <= MAX_RATING_LEVEL_DELTA })),
    battles: w.battles.filter((b) => b.state === "running" && b !== mine).map((b) => battleView(b, "")),
    myBattle: mine ? battleView(mine, key) : null,
    recent: w.recent,
    top,
    me: w.stats[key] ?? null,
    turnSec: TURN_SEC, minBattles: MIN_PVP_BATTLES, maxLevelDelta: MAX_RATING_LEVEL_DELTA,
  };
}

/** game.ts: give the hero the results of duels finished since the last visit (idempotent by result id). */
export function deliverArenaResults(h: HeroState, w: ArenaState | null, key: string): boolean {
  const list = w?.inbox[key];
  if (!list?.length) return false;
  const pvp = (h.stats.pvp ??= { battles: 0, wins: 0, draws: 0 });
  const seen = h.pvpLast ?? 0;
  let got = false;
  for (const r of list) {
    if (r.id <= seen) continue;
    h.pvpLast = r.id; got = true;
    if (r.rated) { pvp.battles += 1; if (r.outcome === "win") pvp.wins += 1; else if (r.outcome === "draw") pvp.draws += 1; }
    const who = r.bot ? "янтарным двойником" : `${r.enemy} (ур. ${r.enemyLevel})`;
    const what = r.outcome === "win" ? "победа" : r.outcome === "loss" ? "поражение" : "ничья";
    addChronicle(h, r.t, `Арена: бой с ${who} — ${what}${r.rated ? "" : " (вне рейтинга)"}.`);
  }
  return got;
}
