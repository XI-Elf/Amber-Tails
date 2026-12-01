// Original setting vocabulary of Amber Tails (races, kinds of beings).
// Ids stay those of the engine; only the words shown to players live here.

export interface RaceInfo {
  /** hero of this race: [male, female] */
  one: [string, string];
  /** the people as a whole */
  many: string;
  /** a townsperson (Master) of this race: [male, female] */
  person: [string, string];
  desc: string;
}

export const RACE_INFO: Record<string, RaceInfo> = {
  HUMAN: {
    one: ["человек", "человек"], many: "люди", person: ["мужчина", "женщина"],
    desc: "Самый распространённый вид под облаками. Ничем не выделяются, кроме уверенности, что всё вокруг построено для них.",
  },
  ELF: {
    one: ["туманник", "туманница"], many: "туманники", person: ["туманник", "туманница"],
    desc: "Бледные долговязые уроженцы верхних облаков. Дышат разрежённым воздухом, говорят разрежённым смыслом и считают дождь своей личной заслугой.",
  },
  ORC: {
    one: ["заплатник", "заплатница"], many: "заплатники", person: ["заплатник", "заплатница"],
    desc: "Народ, который чинит себя сам: выращенные в банках органы, пришитые насосы, третья рука по праздникам. Крепки, как старый котёл, и примерно так же шумят.",
  },
  GOBLIN: {
    one: ["шнырь", "шныриха"], many: "шныри", person: ["шнырь", "шныриха"],
    desc: "Мелкие юркие старьёвщики свалочных островов. Умеют продать вам вашу же пуговицу и честно считают это ремеслом.",
  },
  DWARF: {
    one: ["скальник", "скальница"], many: "скальники", person: ["скальник", "скальница"],
    desc: "Коренастые жители летучих скал, добывающие небесный камень. Боятся только одного: что скала однажды решит лететь в другую сторону.",
  },
};

export function raceTitle(race: string, gender: "m" | "f" = "m"): string {
  const r = RACE_INFO[race] ?? RACE_INFO.HUMAN;
  return r.one[gender === "f" ? 1 : 0];
}

/** Kinds of beings. Engine rules compare codes, so labels can change freely. */
export const BEING_TYPES: [code: string, label: string, legacy: string][] = [
  ["BIPED", "двуногие с мнением", "разумные двуногие"],
  ["ANIMAL", "зверьё", "животные"],
  ["MONSTER", "неучтённые твари", "чудовища"],
  ["UNDEAD", "недоупокоенные", "нежить"],
  ["REPTILE", "холоднокровки", "хладнокровные гады"],
  ["DEMON", "подоблачные бесы", "демоны"],
  ["INSECT", "членистые", "насекомые"],
  ["ELEMENTAL", "погодные сущности", "стихийные существа"],
  ["CONSTRUCT", "самосборы", "конструкты"],
  ["PLANT", "дикорастущие", "растения"],
];
const BY_LABEL = new Map<string, string>();
for (const [code, label, legacy] of BEING_TYPES) { BY_LABEL.set(label, code); BY_LABEL.set(legacy, code); BY_LABEL.set(code, code); }

/** Code of a being type by its current or legacy label (old saves and data keep working). */
export function beingCode(label: string | undefined): string {
  return (label && BY_LABEL.get(label)) || "MONSTER";
}
export const LIVING_BEINGS = new Set(["BIPED", "ANIMAL", "INSECT", "PLANT", "REPTILE"]);
