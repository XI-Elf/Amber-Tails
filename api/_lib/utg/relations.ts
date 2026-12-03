// Port of utg (Universal Text Generator) relations — https://github.com/the-tale/utg
// BSD-3-Clause, Copyright (c) 2014 Yaletski Aliaksei. See NOTICE.md.
// Grammatical properties. A property value is its short Russian id (unique across all relations), as in utg templates: [hero|рд].

export type Rel =
  | "CASE" | "ANIMALITY" | "NUMBER" | "GENDER" | "VERB_FORM" | "VOICE" | "TIME" | "PERSON" | "ASPECT"
  | "ADJECTIVE_CATEGORY" | "GRADE" | "PRONOUN_CATEGORY" | "INTEGER_FORM" | "NOUN_FORM" | "ADJECTIVE_FORM"
  | "PARTICIPLE_FORM" | "WORD_CASE" | "DEPENDENCY_MODE" | "PREPOSITION_FORM" | "WORD_TYPE";

/** records of every relation in utg order; the first record is the default value */
export const RECORDS: Record<Rel, string[]> = {
  CASE: ["им", "рд", "дт", "вн", "тв", "пр"],
  ANIMALITY: ["од", "но"],
  NUMBER: ["ед", "мн"],
  GENDER: ["мр", "ср", "жр"],
  VERB_FORM: ["инф", "изъяв", "пов"],
  VOICE: ["прям", "взв"],
  TIME: ["прш", "нст", "буд"],
  PERSON: ["1л", "2л", "3л"],
  ASPECT: ["несов", "сов"],
  ADJECTIVE_CATEGORY: ["кач", "отн", "прит"],
  GRADE: ["пол", "сравн", "прев"],
  PRONOUN_CATEGORY: ["личн", "возвр", "притяж", "вопр", "относ", "указат", "опред", "отриц", "неопр", "взаимн"],
  INTEGER_FORM: ["цо", "цд", "цсд", "цост", "цмм"],
  NOUN_FORM: ["нс", "счт"],
  ADJECTIVE_FORM: ["полнприл", "крприл"],
  PARTICIPLE_FORM: ["полнприч", "крприч"],
  WORD_CASE: ["строч", "загл"],
  DEPENDENCY_MODE: ["пзв", "сзв"],
  PREPOSITION_FORM: ["осн", "алт", "спц"],
  WORD_TYPE: ["сущ", "прил", "мест", "гл", "прич", "целое", "текст", "предл"],
};

/** value id -> its relation */
export const REL_OF: Record<string, Rel> = {};
for (const rel of Object.keys(RECORDS) as Rel[]) for (const v of RECORDS[rel]) REL_OF[v] = rel;

export type WordType = "сущ" | "прил" | "мест" | "гл" | "прич" | "целое" | "текст" | "предл";
/** utg numeric values of word types (used to order homonyms in a dictionary) */
export const WORD_TYPE_VALUE: Record<WordType, number> = { "сущ": 0, "прил": 1, "мест": 2, "гл": 3, "прич": 4, "целое": 5, "текст": 6, "предл": 10 };

/** properties that choose a form, in schema order */
export const SCHEMA: Record<WordType, Rel[]> = {
  "сущ": ["NOUN_FORM", "NUMBER", "CASE"],
  "прил": ["ADJECTIVE_FORM", "GRADE", "ANIMALITY", "NUMBER", "CASE", "GENDER"],
  "мест": ["ANIMALITY", "NUMBER", "CASE", "GENDER"],
  "гл": ["VERB_FORM", "TIME", "NUMBER", "PERSON", "GENDER"],
  "прич": ["PARTICIPLE_FORM", "TIME", "ANIMALITY", "NUMBER", "CASE", "GENDER"],
  "целое": [],
  "текст": [],
  "предл": ["PREPOSITION_FORM"],
};

/** a value in a key makes these relations meaningless for the rest of the key (utg restrictions.RESTRICTIONS) */
export const RESTRICTIONS: Record<WordType, Record<string, Rel[]>> = {
  "сущ": { "мн": ["GENDER"] },
  "прил": { "мн": ["GENDER"], "отн": ["GRADE"], "прит": ["GRADE"], "крприл": ["CASE", "ANIMALITY", "GRADE"], "сравн": ["NUMBER", "CASE", "GENDER", "ANIMALITY"] },
  "мест": { "мн": ["GENDER"] },
  "гл": { "инф": ["TIME", "PERSON", "NUMBER", "GENDER"], "пов": ["TIME", "GENDER"], "мн": ["GENDER"], "прш": ["PERSON"], "нст": ["GENDER"], "буд": ["GENDER"] },
  "прич": { "мн": ["GENDER"], "крприч": ["TIME", "VOICE", "CASE", "ANIMALITY"] },
  "целое": {}, "текст": {}, "предл": {},
};

/** keys containing all of these values do not exist (utg restrictions.RESTRICTED_KEY_PARTS) */
export const RESTRICTED_KEY_PARTS: Partial<Record<WordType, string[][]>> = {
  "сущ": [["счт", "ед"]],
  "гл": [["пов", "3л"], ["пов", "1л", "ед"]],
};

export const CONSONANTS = new Set("бвгджзйклмнпрстфхцчшщъьБВГДЖЗЙКЛМНПРСТФХЦЧШЩЪЬ");
export const VOWELS = new Set("аеёиоуыэюяАЕЁИОУЫЭЮЯ");
const J_VOWELS = new Set("еёюяЕЁЮЯ");
export const NOT_J_VOWELS = new Set([...VOWELS].filter((c) => !J_VOWELS.has(c)));
