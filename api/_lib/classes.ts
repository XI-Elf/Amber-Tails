// Amber Tails — hero archetypes (chosen at level 3) and classes (chosen at level 13).
// A new hero has neither: the first levels are spent collecting abilities, then the hero picks a direction,
// and later a class inside it. Which classes are offered depends on the abilities the hero has collected.
// Archetype ids are the same as The Tale's (PHYSICAL / MAGICAL / NEUTRAL), so phys/magic damage and loot keep working.

export const ARCHETYPE_LEVEL = 3;
export const CLASS_LEVEL = 13;

export interface HeroArchetype {
  id: string;
  name: string;
  /** one sentence for the player */
  desc: string;
  /** share of physical damage / preference for physical items (The Tale archetype) */
  phys: number;
  /** abilities this archetype is offered more often */
  pool: string[];
}

export const HERO_ARCHETYPES: HeroArchetype[] = [
  {
    id: "PHYSICAL", name: "Рубака", phys: 0.75,
    desc: "Полагается на физическую силу: бьёт оружием и кулаками, крепок здоровьем и носит броню потяжелее.",
    pool: ["STRONG_HIT", "INSANE_STRIKE", "RUN_UP_PUSH", "BERSERK", "THICK", "STRONG", "CRITICAL_HIT", "MAGIC_MUSHROOM", "COMRADE", "COHERENCE", "THOUGHTFUL", "WALKER"],
  },
  {
    id: "MAGICAL", name: "Кудесник", phys: 0.25,
    desc: "Полагается на магическую силу: огонь, яд, холод и лечение прямо посреди боя.",
    pool: ["FIREBALL", "POISON_CLOUD", "FREEZING", "VAMPIRE_STRIKE", "REGENERATION", "MAGIC_MUSHROOM", "GIFTED", "OPEN_MINDED", "WITCHCRAFT", "SACREDNESS", "MAGE_MECHANICS", "HEALING"],
  },
  {
    id: "NEUTRAL", name: "Словоблуд", phys: 0.5,
    desc: "Полагается на силу слова: заговаривает врагу зубы, уговаривает заказчиков платить больше и выторговывает лучшую цену.",
    pool: ["SIDESTEP", "CHARISMA", "DIPLOMATIC", "HUCKSTER", "BUSINESSMAN", "SELFISH", "IMPROVISER", "SOCIABILITY", "WANDERER", "PICKY", "THRIFTY", "DANDY", "FAST"],
  },
];

/** Class perk: one multiplier applied by the engine. */
export type PerkKind = "damage" | "health" | "companion" | "experience" | "initiative" | "gold" | "speed";
export const PERK_TEXT: Record<PerkKind, string> = {
  damage: "урона", health: "здоровья", companion: "здоровья спутника", experience: "опыта",
  initiative: "скорости в бою", gold: "к награде за задания", speed: "скорости в пути",
};

export interface HeroClass {
  id: string;
  archetype: string;
  name: string;
  desc: string;
  /** abilities that make a hero fit this class; they are also offered more often after the choice */
  keys: string[];
  perk: PerkKind;
  mult: number;
}

export const HERO_CLASSES: HeroClass[] = [
  // Рубака
  { id: "BERSERKER", archetype: "PHYSICAL", name: "Берсерк", perk: "damage", mult: 1.1,
    desc: "Бьёт сильнее всех и тем злее, чем хуже дела.", keys: ["BERSERK", "INSANE_STRIKE", "MAGIC_MUSHROOM", "STRONG_HIT", "STRONG"] },
  { id: "GUARDIAN", archetype: "PHYSICAL", name: "Страж", perk: "health", mult: 1.15,
    desc: "Стоит до последнего: крепок, латает себя и сбивает врага с ног.", keys: ["THICK", "REGENERATION", "RUN_UP_PUSH", "STRONG"] },
  { id: "LEADER", archetype: "PHYSICAL", name: "Вожак", perk: "companion", mult: 1.25,
    desc: "Воюет не один: спутник при нём крепче и дерётся лучше.", keys: ["COMRADE", "COHERENCE", "THOUGHTFUL", "WALKER", "HEALING", "SOCIABILITY"] },
  // Кудесник
  { id: "BATTLEMAGE", archetype: "MAGICAL", name: "Боевой маг", perk: "damage", mult: 1.1,
    desc: "Жжёт, травит и морозит: всё, что умеет, направлено на врага.", keys: ["FIREBALL", "POISON_CLOUD", "FREEZING", "CRITICAL_HIT"] },
  { id: "HEALER", archetype: "MAGICAL", name: "Целитель", perk: "health", mult: 1.15,
    desc: "Лечит себя и спутника и забирает здоровье у противника.", keys: ["REGENERATION", "VAMPIRE_STRIKE", "HEALING", "WITCHCRAFT", "THICK"] },
  { id: "SAGE", archetype: "MAGICAL", name: "Мудрец", perk: "experience", mult: 1.1,
    desc: "Учится быстрее остальных и понимает даже духов и самосборов.", keys: ["GIFTED", "OPEN_MINDED", "MAGE_MECHANICS", "SACREDNESS", "SERVICE"] },
  // Словоблуд
  { id: "JESTER", archetype: "NEUTRAL", name: "Балагур", perk: "initiative", mult: 1.1,
    desc: "Заговаривает врагу зубы прямо в бою: пока тот слушает байки, балагур успевает ударить первым.", keys: ["SIDESTEP", "IMPROVISER", "CHARISMA", "FAST", "SPEEDUP"] },
  { id: "MERCHANT", archetype: "NEUTRAL", name: "Торгаш", perk: "gold", mult: 1.1,
    desc: "Уболтает любого купца и заказчика: дороже продаёт, дешевле покупает и больше получает за работу.", keys: ["HUCKSTER", "BUSINESSMAN", "PICKY", "THRIFTY", "DANDY", "ECONOMIC"] },
  { id: "DIPLOMAT", archetype: "NEUTRAL", name: "Дипломат", perk: "speed", mult: 1.1,
    desc: "Договорится с любым стражником, перевозчиком и попутчиком, поэтому всюду проходит быстрее.", keys: ["DIPLOMATIC", "CHARISMA", "SELFISH", "SOCIABILITY", "WANDERER"] },
];

export const archetypeById = (id: string | null | undefined) => HERO_ARCHETYPES.find((a) => a.id === id);
export const classById = (id: string | null | undefined) => HERO_CLASSES.find((c) => c.id === id);
export const perkLabel = (c: HeroClass) => `+${Math.round((c.mult - 1) * 100)}% ${PERK_TEXT[c.perk]}`;

type Abilities = Record<string, number>;
/** How well the hero's abilities fit a list of key abilities: sum of their levels. */
export const fitScore = (abilities: Abilities, keys: string[]) => keys.reduce((s, id) => s + (abilities[id] || 0), 0);

/**
 * Classes offered at level 13: those of the archetype the hero's abilities fit (at least one key ability),
 * best fit first; never fewer than two, so there is always a real choice.
 */
export function classOptions(archetype: string, abilities: Abilities): HeroClass[] {
  const all = HERO_CLASSES.filter((c) => c.archetype === archetype)
    .map((c, i) => ({ c, s: fitScore(abilities, c.keys), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i);
  const fit = all.filter((x) => x.s > 0);
  return (fit.length >= 2 ? fit : all.slice(0, Math.max(2, fit.length))).map((x) => x.c);
}

/** The archetype the hero leans to by collected abilities (used when the player does not choose). */
export function bestArchetype(abilities: Abilities, rnd: () => number): string {
  const scored = HERO_ARCHETYPES.map((a) => ({ id: a.id, s: fitScore(abilities, a.pool) + rnd() * 0.5 }));
  return scored.sort((a, b) => b.s - a.s)[0].id;
}

/** Weight of an ability when the hero is offered abilities to learn. */
export function abilityWeight(archetype: string | null | undefined, heroClass: string | null | undefined, id: string): number {
  if (classById(heroClass)?.keys.includes(id)) return 4;
  if (archetypeById(archetype)?.pool.includes(id)) return 2.5;
  return 1;
}
