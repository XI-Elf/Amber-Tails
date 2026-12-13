// Attitudes of the six peoples towards each other, as set by the game owner (2026-12-09).
// Directional: ATTITUDES[a][b] is how people `a` regard people `b` (it need not match b -> a).
// This is the only table of race relations. Peoples in open conflict may live in the same city
// (owner's choice, 2026-12-09): that is tension, not a ban. Game rules using it are at the end of the file.

export type RaceId = "HUMAN" | "ELF" | "ORC" | "GOBLIN" | "DWARF" | "HALFLING";
export const RACE_IDS: RaceId[] = ["HUMAN", "ELF", "ORC", "GOBLIN", "DWARF", "HALFLING"];

/** Extra colour of an attitude that the warmth score alone does not carry. */
export type AttitudeShade = "arrogant" | "envious" | "contempt";

export interface Attitude {
  /** warmth: -2 negative, -1 neutral leaning negative, 0 neutral, +1 neutral leaning positive, +2 positive */
  warmth: -2 | -1 | 0 | 1 | 2;
  /** ready to fight, not only to dislike ("агресивно") */
  aggressive: boolean;
  shade?: AttitudeShade;
  /** the owner's own words for this attitude */
  label: string;
}

const a = (warmth: Attitude["warmth"], aggressive: boolean, label: string, shade?: AttitudeShade): Attitude =>
  shade ? { warmth, aggressive, shade, label } : { warmth, aggressive, label };

export const ATTITUDES: Record<RaceId, Record<RaceId, Attitude | undefined>> = {
  ELF: {
    ELF: undefined,
    DWARF: a(-1, false, "нейтрально-негативне"),
    HUMAN: a(0, false, "нейтрально-зверхнє", "arrogant"),
    HALFLING: a(2, false, "позитивне"),
    ORC: a(-2, true, "негативно-агресивне"),
    GOBLIN: a(-2, true, "негативно-агресивне"),
  },
  DWARF: {
    DWARF: undefined,
    ELF: a(-1, false, "нейтрально-негативне"),
    HUMAN: a(1, false, "нейтрально-позитивне"),
    HALFLING: a(2, false, "позитивне"),
    ORC: a(-2, true, "негативно-агресивне"),
    GOBLIN: a(-2, false, "негативно-зверхнє, зі зневагою (ставляться до них як до сміття)", "contempt"),
  },
  HUMAN: {
    HUMAN: undefined,
    ELF: a(0, false, "нейтральне із заздрістю, але загалом без негативного ставлення", "envious"),
    DWARF: a(1, false, "нейтрально-позитивне"),
    HALFLING: a(2, false, "позитивно-зверхнє", "arrogant"),
    ORC: a(-2, true, "негативно-агресивне"),
    GOBLIN: a(-2, true, "негативно-агресивне"),
  },
  HALFLING: {
    HALFLING: undefined,
    ELF: a(2, false, "позитивне"),
    HUMAN: a(2, false, "позитивне"),
    DWARF: a(2, false, "позитивне"),
    ORC: a(-2, false, "негативне"),
    GOBLIN: a(-2, true, "агресивно-негативне"),
  },
  ORC: {
    ORC: undefined,
    ELF: a(0, true, "агресивно-нейтральне"),
    HUMAN: a(0, true, "агресивно-нейтральне"),
    DWARF: a(0, true, "агресивно-нейтральне"),
    HALFLING: a(0, true, "агресивно-нейтральне"),
    GOBLIN: a(0, false, "нейтрально-зверхнє", "arrogant"),
  },
  GOBLIN: {
    GOBLIN: undefined,
    ELF: a(-2, false, "негативне"),
    HUMAN: a(-2, false, "негативне"),
    DWARF: a(-2, false, "негативне"),
    ORC: a(-2, false, "негативне"),
    HALFLING: a(-2, true, "негативно-агресивне"),
  },
};

/** Open conflicts, exactly as the owner listed them: [side, target]. A separate parameter from ATTITUDES:
 *  never derived from aggression, dislike or contempt, never mirrored automatically, and it does not change
 *  the attitude. No entry in one direction does not mean that side cannot defend itself. */
export const DIRECT_CONFLICTS: [RaceId, RaceId][] = [
  ["ELF", "ORC"],
  ["ELF", "GOBLIN"],
  ["DWARF", "ORC"],
  ["HUMAN", "ORC"],
  ["HUMAN", "GOBLIN"],
  ["HALFLING", "GOBLIN"],
  ["GOBLIN", "ELF"],
  ["GOBLIN", "HUMAN"],
  ["GOBLIN", "HALFLING"],
  ["ORC", "ELF"],
  ["ORC", "HUMAN"],
];

/** How people `from` regard people `to`; undefined for the same people or an unknown race. */
export const attitude = (from: string, to: string): Attitude | undefined =>
  (ATTITUDES as Record<string, Record<string, Attitude | undefined>>)[from]?.[to];

/** True when `from` is in open conflict with `to` (directional, as listed). */
export const inConflict = (from: string, to: string): boolean =>
  DIRECT_CONFLICTS.some(([x, y]) => x === from && y === to);

/** True when at least one of the two peoples has an open conflict with the other. */
export const atWar = (a: string, b: string): boolean => inConflict(a, b) || inConflict(b, a);

// ---------- game rules built on the table (owner's choice, 2026-12-09: diary, quests, cities, arena) ----------

/** City stability lost per open conflict direction, weighted by the shares of both peoples in the city. */
export const RACE_TENSION_PER_CONFLICT = -0.5;
/** Extra damage on the arena when the attacker's people is in open conflict with the defender's. */
export const ARENA_CONFLICT_DAMAGE_BONUS = 0.05;
/** Chance per quest that a Master of a people the hero's people is in conflict with may not come out of it well. */
export const QUEST_GRUDGE_PROBABILITY = 0.5;
/** Chance per quest that a Master of a people the hero's people regard warmly (warmth +2) may not come out of it badly. */
export const QUEST_SYMPATHY_PROBABILITY = 0.25;

/** «межрасовая напряжённость»: stability penalty of a city from the open conflicts between the peoples living there. */
export function raceTension(races: Record<string, number>): number {
  let sum = 0;
  for (const [a, b] of DIRECT_CONFLICTS) sum += (races[a] || 0) * (races[b] || 0);
  return RACE_TENSION_PER_CONFLICT * sum;
}

/** Diary tags of how people `from` regard people `to` (restrictions of the RACE_MEET phrases). */
export function attitudeTags(from: string, to: string): string[] {
  const t = attitude(from, to);
  if (!t) return [];
  const tags: string[] = [];
  if (inConflict(from, to)) tags.push("conflict");
  if (t.aggressive) tags.push("aggressive");
  if (t.shade) tags.push(t.shade);
  if (t.warmth >= 1) tags.push("warm");
  if (t.warmth <= -1) tags.push("cold");
  return tags;
}
