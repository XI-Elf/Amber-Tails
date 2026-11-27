// Amber Tails — ZPG simulation engine.
// Pure TypeScript: runs in the Vercel function api/game.ts; types are shared with the client.
// Monsters, loot and artifacts come from The Tale lore (BSD-3-Clause), see NOTICE.md.
import { ARTIFACTS, MOBS, SLOTS } from "./lore.js";
export { SLOTS };

export const TICK_SEC = 15;
export const MAX_CATCHUP_TICKS = Math.floor((3 * 24 * 3600) / TICK_SEC); // 3 days
export const DIARY_LIMIT = 60;
export const HELP_COST = 30;
export const MAX_ENERGY = 100;
export const ENERGY_PER_TICK = 1 / 6; // +10 energy per 15 min

export type Gender = "m" | "f";
export type Mode = "town" | "travel" | "fight" | "return" | "dead";
export type DiaryKind =
  | "flavor" | "fight" | "quest" | "level" | "loot" | "town" | "death" | "spirit" | "away";

export interface Item { name: string; price: number }
export interface Monster { name: string; type: string; mob: number; level: number; hp: number; maxHp: number; atk: number }
export interface Artifact { name: string; slot: number; power: number }
export interface Quest { title: string; length: number; progress: number; reward: number }
export interface DiaryEntry { t: number; text: string; kind: DiaryKind }

export interface HeroState {
  name: string;
  gender: Gender;
  level: number;
  exp: number;
  hp: number;
  maxHp: number;
  gold: number;
  energy: number;
  equipment: (Artifact | null)[]; // indexed by SLOTS
  potions: number;
  inventory: Item[];
  invCap: number;
  mode: Mode;
  prevMode: Mode;
  modeTicks: number;
  town: string;
  quest: Quest | null;
  monster: Monster | null;
  stats: { kills: number; quests: number; deaths: number; goldEarned: number; ticks: number };
  diary: DiaryEntry[];
}

// ---------- content (original to Amber Tails) ----------

export const TOWNS = [
  "Смолград", "Янтарная Гавань", "Медовый Брод", "Каменный Улей", "Тихоречье", "Сосновый Вал",
];

const QUESTS = [
  "Отнести письмо травнице в Шепчущий бор",
  "Найти пропавшую козу у Солёных топей",
  "Выкурить барсуков из руин Старой Смолокурни",
  "Собрать светляков в Пещере Светляков",
  "Проверить, не проснулся ли Безымянный курган",
  "Сопроводить торговца через Ржавый перевал",
  "Принести мешок песка с Туманных дюн",
  "Вернуть мельнику украденный жернов",
  "Разузнать, кто воет по ночам у Кривого моста",
  "Доставить бочку мёда в соседний трактир",
  "Отыскать янтарь размером с кулак",
  "Починить сигнальный костёр на Лысом холме",
];

// ---------- helpers ----------

const rnd = () => Math.random();
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const rint = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const v = (h: HeroState, m: string, f: string) => (h.gender === "f" ? f : m);

export const expToNext = (level: number) => Math.round(80 * level * level);
export const gearPower = (h: HeroState) => h.equipment.reduce((s, a) => s + (a ? a.power : 0), 0);
export const heroAttack = (h: HeroState) => Math.round(4 + h.level * 2 + gearPower(h) * 0.3);
export const heroDefense = (h: HeroState) => Math.round(gearPower(h) * 0.25);
export const artifactPrice = (level: number) => Math.round(30 * Math.pow(level + 1, 1.9));
export const POTION_PRICE = 15;

function log(h: HeroState, t: number, kind: DiaryKind, text: string) {
  h.diary.push({ t, kind, text });
  if (h.diary.length > DIARY_LIMIT) h.diary.splice(0, h.diary.length - DIARY_LIMIT);
}

const FLAVOR: ((h: HeroState) => string)[] = [
  (h) => `${h.name} насвистывает песенку про трёх ежей.`,
  (h) => `${h.name} ${v(h, "нашёл", "нашла")} на тропе подкову и ${v(h, "загадал", "загадала")} желание.`,
  (h) => `${h.name} спорит с вороной о погоде. Ворона побеждает.`,
  (h) => `${h.name} ${v(h, "остановился", "остановилась")} полюбоваться закатом цвета янтаря.`,
  (h) => `${h.name} пересчитывает монеты. Опять не сходится.`,
  (h) => `${h.name} ${v(h, "наступил", "наступила")} в лужу и долго ругается на неё.`,
  (h) => `${h.name} делится сухарём с бродячим псом.`,
  (h) => `${h.name} пишет на камне: «Здесь был${v(h, "", "а")} ${h.name}».`,
  (h) => `Мимо пролетела сорока. ${h.name} проверяет, всё ли на месте в сумке.`,
  (h) => `${h.name} чувствует, что Янтарный дух за ${v(h, "ним", "ней")} присматривает.`,
  (h) => `${h.name} ${v(h, "сочинил", "сочинила")} стишок про ${h.equipment[0]?.name ?? "свои кулаки"}.`,
  (h) => `Дорогу перебежал ёж. ${h.name} уважительно кивает ему.`,
  (h) => `${h.name} ${v(h, "заблудился", "заблудилась")}, но делает вид, что так и задумано.`,
  (h) => `${h.name} пробует незнакомую ягоду. Вкусно, но язык посинел.`,
];

// ---------- creation ----------

export function newHero(name: string, gender: Gender, now: number): HeroState {
  const h: HeroState = {
    name, gender, level: 1, exp: 0, hp: 40, maxHp: 40, gold: 20, energy: 50,
    equipment: SLOTS.map(() => null), potions: 1, inventory: [], invCap: 10,
    mode: "town", prevMode: "town", modeTicks: 0, town: pick(TOWNS),
    quest: null, monster: null,
    stats: { kills: 0, quests: 0, deaths: 0, goldEarned: 0, ticks: 0 },
    diary: [],
  };
  log(h, now, "town", `${h.name} ${v(h, "проснулся", "проснулась")} в городе ${h.town} с чувством, что пора совершить что-нибудь великое.`);
  return h;
}

// ---------- simulation ----------

function gainExp(h: HeroState, amount: number, t: number) {
  h.exp += amount;
  while (h.exp >= expToNext(h.level)) {
    h.exp -= expToNext(h.level);
    h.level += 1;
    h.maxHp += 15;
    h.hp = h.maxHp;
    h.invCap = 10 + Math.floor(h.level / 3);
    log(h, t, "level", `${h.name} ${v(h, "достиг", "достигла")} ${h.level}-го уровня! Здоровье восстановлено.`);
  }
}

function gainGold(h: HeroState, amount: number) {
  h.gold += amount;
  h.stats.goldEarned += amount;
}

function spawnMonster(h: HeroState): Monster {
  const fits = MOBS.map((m, i) => i).filter((i) => MOBS[i][1] <= h.level);
  const fresh = fits.filter((i) => MOBS[i][1] >= h.level - 15);
  const mob = pick(fresh.length >= 5 ? fresh : fits);
  const level = Math.max(1, h.level + rint(-1, 1));
  const maxHp = 15 + level * 10 + rint(0, 6);
  return { name: MOBS[mob][0], type: MOBS[mob][2], mob, level, hp: maxHp, maxHp, atk: 1 + level * 2.4 + Math.max(0, level - 5) * 1.0 };
}

function rollArtifact(h: HeroState, pool?: number[]): Artifact | null {
  const ids = (pool && pool.length ? pool : ARTIFACTS.map((_, i) => i)).filter((i) => ARTIFACTS[i][1] <= h.level + 5);
  if (!ids.length) return null;
  const [name, , slot] = ARTIFACTS[pick(ids)];
  return { name, slot, power: Math.max(1, Math.round(h.level * (0.8 + rnd() * 0.4))) };
}

/** Equip if better than what is in the slot. Returns true if equipped. */
function tryEquip(h: HeroState, a: Artifact, t: number, how: string): boolean {
  const cur = h.equipment[a.slot];
  if (cur && cur.power >= a.power) return false;
  h.equipment[a.slot] = a;
  log(h, t, "loot", `${h.name} ${how}: ${a.name} (${SLOTS[a.slot]}, сила ${a.power})${cur ? ` вместо «${cur.name}»` : ""}.`);
  return true;
}

function startFight(h: HeroState, t: number) {
  h.monster = spawnMonster(h);
  h.prevMode = h.mode;
  h.mode = "fight";
  log(h, t, "fight", `На пути — ${h.monster.name} (${h.monster.type}, ур. ${h.monster.level}). ${h.name} вступает в бой!`);
}

function enterTown(h: HeroState, t: number) {
  h.mode = "town";
  h.modeTicks = 0;
  h.quest = null;
  h.town = pick(TOWNS);
  log(h, t, "town", `${h.name} ${v(h, "добрался", "добралась")} до города ${h.town}.`);
}

function tickTown(h: HeroState, t: number) {
  if (h.modeTicks === 0 && h.inventory.length > 0) {
    const sum = h.inventory.reduce((s, i) => s + i.price, 0);
    log(h, t, "town", `${h.name} ${v(h, "продал", "продала")} добычу (${h.inventory.length} шт.) за ${sum} зол.`);
    gainGold(h, sum);
    h.inventory = [];
  }
  if (h.modeTicks === 1) {
    const price = artifactPrice(h.level);
    if (h.gold >= price + POTION_PRICE * 2) {
      // shop for the empty or weakest slot
      let slot = h.equipment.findIndex((a) => !a);
      if (slot < 0) slot = h.equipment.reduce((w, a, i, arr) => (a!.power < arr[w]!.power ? i : w), 0);
      const ids = ARTIFACTS.map((_, i) => i).filter((i) => ARTIFACTS[i][2] === slot && ARTIFACTS[i][1] <= h.level + 5);
      const a = rollArtifact(h, ids);
      if (a && (!h.equipment[slot] || h.equipment[slot]!.power < a.power)) {
        h.gold -= price;
        tryEquip(h, a, t, `${v(h, "купил", "купила")} за ${price} зол.`);
      }
    }
    let bought = 0;
    while (h.potions < 3 && h.gold >= POTION_PRICE) {
      h.gold -= POTION_PRICE;
      h.potions += 1;
      bought += 1;
    }
    if (bought) log(h, t, "town", `${h.name} ${v(h, "запасся", "запаслась")} зельями (+${bought}).`);
  }
  h.hp = Math.min(h.maxHp, h.hp + Math.ceil(h.maxHp * 0.2));
  h.modeTicks += 1;
  if (h.modeTicks >= 4 && h.hp >= h.maxHp) {
    const length = rint(12, 20) + h.level * 2;
    h.quest = { title: pick(QUESTS), length, progress: 0, reward: 15 + h.level * 8 };
    h.mode = "travel";
    h.modeTicks = 0;
    log(h, t, "quest", `Новое задание: «${h.quest.title}». ${h.name} отправляется в путь.`);
  }
}

function lowHp(h: HeroState) { return h.hp < h.maxHp * 0.3; }

function tryPotion(h: HeroState, t: number): boolean {
  if (h.potions <= 0) return false;
  h.potions -= 1;
  h.hp = Math.min(h.maxHp, h.hp + Math.ceil(h.maxHp * 0.5));
  log(h, t, "flavor", `${h.name} ${v(h, "выпил", "выпила")} зелье и снова бодр${v(h, "", "а")}.`);
  return true;
}

function findLoot(h: HeroState, t: number, from?: Monster) {
  const pool = from ? MOBS[from.mob][3] : MOBS[pick(MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= h.level))][3];
  const item: Item = { name: pick(pool), price: rint(2, 6) * (from ? from.level : h.level) };
  if (h.inventory.length >= h.invCap) {
    if (from) return; // silently leave it
    log(h, t, "loot", `${h.name} ${v(h, "нашёл", "нашла")} ${item.name}, но сумка уже полна.`);
    return;
  }
  h.inventory.push(item);
  log(h, t, "loot", from
    ? `С врага ${h.name} ${v(h, "снял", "сняла")}: ${item.name}.`
    : `${h.name} ${v(h, "подобрал", "подобрала")} с земли: ${item.name}.`);
}

function tickTravel(h: HeroState, t: number) {
  const q = h.quest!;
  if (lowHp(h) && !tryPotion(h, t)) {
    h.mode = "return";
    h.modeTicks = Math.max(3, Math.ceil(q.progress / 2));
    log(h, t, "quest", `${h.name} ${v(h, "изранен", "изранена")} и поворачивает к городу, отложив задание.`);
    return;
  }
  q.progress += 1;
  if (q.progress >= q.length) {
    h.stats.quests += 1;
    gainGold(h, q.reward);
    log(h, t, "quest", `Задание «${q.title}» выполнено! Награда: ${q.reward} зол. и ${20 + h.level * 15} опыта.`);
    gainExp(h, 20 + h.level * 15, t);
    h.mode = "return";
    h.modeTicks = Math.ceil(q.length / 3);
    return;
  }
  const r = rnd();
  if (r < 0.15) startFight(h, t);
  else if (r < 0.27) log(h, t, "flavor", pick(FLAVOR)(h));
  else if (r < 0.34) findLoot(h, t);
  if (h.inventory.length >= h.invCap && h.mode === "travel" && rnd() < 0.3) {
    h.mode = "return";
    h.modeTicks = Math.max(3, Math.ceil(q.progress / 2));
    log(h, t, "town", `Сумка ломится от добра. ${h.name} идёт в город торговать.`);
  }
}

function tickReturn(h: HeroState, t: number) {
  if (lowHp(h)) tryPotion(h, t);
  h.modeTicks -= 1;
  if (h.modeTicks <= 0) { enterTown(h, t); return; }
  const r = rnd();
  if (r < 0.08) startFight(h, t);
  else if (r < 0.18) log(h, t, "flavor", pick(FLAVOR)(h));
}

function finishFight(h: HeroState, t: number) {
  const m = h.monster!;
  h.stats.kills += 1;
  const gold = rint(1, 4) * m.level;
  gainGold(h, gold);
  log(h, t, "fight", `Победа над врагом: ${m.name}. +${4 + m.level * 3} опыта, +${gold} зол.`);
  gainExp(h, 4 + m.level * 3, t);
  if (rnd() < 0.06) {
    const a = rollArtifact(h, MOBS[m.mob][4]);
    if (a && !tryEquip(h, a, t, `${v(h, "добыл", "добыла")} артефакт`) && h.inventory.length < h.invCap) {
      h.inventory.push({ name: a.name, price: a.power * 8 });
      log(h, t, "loot", `${h.name} ${v(h, "добыл", "добыла")} артефакт «${a.name}», но свой лучше. Пойдёт на продажу.`);
    }
  } else if (rnd() < 0.6) findLoot(h, t, m);
  h.monster = null;
  h.mode = h.prevMode === "fight" ? "travel" : h.prevMode;
  if (h.mode === "travel" && !h.quest) h.mode = "return";
}

function tickFight(h: HeroState, t: number) {
  const m = h.monster!;
  const atk = heroAttack(h);
  m.hp -= Math.max(1, Math.round(atk * (0.7 + rnd() * 0.6)));
  if (m.hp <= 0) { m.hp = 0; finishFight(h, t); return; }
  const dmg = Math.max(1, Math.round(m.atk * (0.7 + rnd() * 0.6) - heroDefense(h)));
  h.hp -= dmg;
  if (h.hp <= 0 && !tryPotion(h, t)) {
    h.hp = 0;
    h.stats.deaths += 1;
    const lost = Math.floor(h.gold * 0.1);
    h.gold -= lost;
    log(h, t, "death", `${m.name} оказывается сильнее. ${h.name} ${v(h, "пал", "пала")} в бою${lost ? ` и ${v(h, "потерял", "потеряла")} ${lost} зол.` : "."}`);
    h.monster = null;
    h.quest = null;
    h.mode = "dead";
    h.modeTicks = 8;
  }
}

function tickDead(h: HeroState, t: number) {
  h.modeTicks -= 1;
  if (h.modeTicks <= 0) revive(h, t, `${h.name} ${v(h, "очнулся", "очнулась")} в храме. Жизнь продолжается!`);
}

function revive(h: HeroState, t: number, text: string) {
  h.hp = Math.ceil(h.maxHp * 0.5);
  h.mode = "town";
  h.modeTicks = 0;
  h.town = pick(TOWNS);
  log(h, t, "town", text);
}

export function step(h: HeroState, t: number) {
  h.stats.ticks += 1;
  h.energy = Math.min(MAX_ENERGY, h.energy + ENERGY_PER_TICK);
  switch (h.mode) {
    case "town": return tickTown(h, t);
    case "travel": return h.quest ? tickTravel(h, t) : enterTown(h, t);
    case "return": return tickReturn(h, t);
    case "fight": return h.monster ? tickFight(h, t) : (h.mode = "return", h.modeTicks = 3, undefined);
    case "dead": return tickDead(h, t);
  }
}

/** Simulate all ticks between lastTick and now. Returns the new lastTick (ms). */
export function advance(h: HeroState, lastTick: number, now: number): number {
  let ticks = Math.floor((now - lastTick) / (TICK_SEC * 1000));
  if (ticks <= 0) return lastTick;
  let start = lastTick;
  if (ticks > MAX_CATCHUP_TICKS) {
    start = now - MAX_CATCHUP_TICKS * TICK_SEC * 1000;
    ticks = MAX_CATCHUP_TICKS;
  }
  const before = { ...h.stats, level: h.level, gold: h.gold };
  for (let i = 1; i <= ticks; i++) step(h, start + i * TICK_SEC * 1000);
  if (ticks >= 40) {
    const hours = ((ticks * TICK_SEC) / 3600).toFixed(1);
    const parts = [
      `побед: ${h.stats.kills - before.kills}`,
      `заданий: ${h.stats.quests - before.quests}`,
      `золота добыто: ${h.stats.goldEarned - before.goldEarned}`,
    ];
    if (h.level > before.level) parts.push(`уровней: +${h.level - before.level}`);
    if (h.stats.deaths > before.deaths) parts.push(`смертей: ${h.stats.deaths - before.deaths}`);
    log(h, now, "away", `Пока Янтарный дух дремал (${hours} ч): ${parts.join(", ")}.`);
  }
  return start + ticks * TICK_SEC * 1000;
}

/** Player's intervention ("Благословить"). Returns an error string or null. */
export function bless(h: HeroState, t: number): string | null {
  if (h.energy < HELP_COST) return "Недостаточно янтарной силы";
  h.energy -= HELP_COST;
  if (h.mode === "dead") {
    revive(h, t, `Янтарный свет вернул ${h.name} к жизни прямо на месте!`);
    h.hp = h.maxHp;
  } else if (h.mode === "fight" && h.monster) {
    const dmg = Math.ceil(h.monster.maxHp * 0.6);
    h.monster.hp -= dmg;
    log(h, t, "spirit", `С неба ударил янтарный луч: ${h.monster.name} теряет ${dmg} здоровья!`);
    if (h.monster.hp <= 0) { h.monster.hp = 0; finishFight(h, t); }
  } else if (h.hp < h.maxHp) {
    h.hp = h.maxHp;
    log(h, t, "spirit", `${h.name} чувствует тёплое сияние. Раны затянулись.`);
  } else {
    gainGold(h, 5 * h.level);
    log(h, t, "spirit", `${h.name} ${v(h, "нашёл", "нашла")} в кармане ${5 * h.level} зол., которых там точно не было.`);
  }
  return null;
}
