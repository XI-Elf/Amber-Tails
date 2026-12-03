// Diary and journal texts: the utg engine (api/_lib/utg) + our phrases (api/_lib/phrases.ts) + the generated dictionary.
//   phrase("BATTLE_VICTORY", { hero: heroForm(h), mob: "Посмертный должник", exp: 12, coins: 5 })
// A string var is a game name from the dictionary (declined) or else plain text; a number agrees with nouns ([монета|coins]).
import { NAMES, VOCAB } from "./lexicon_data.js";
import { PHRASES } from "./phrases.js";
import { nameWord } from "./utg/names.js";
import { Lexicon, Template, type Externals } from "./utg/templates.js";
import { Dictionary, integer, Properties, text, typeCache, Word, WordForm } from "./utg/words.js";
import type { WordType } from "./utg/relations.js";

export const EXTERNALS = ["hero", "mob", "companion", "actor", "killer", "artifact", "item", "old", "town", "coins", "exp", "level",
  "energy", "hp", "power", "value", "count", "price", "ability", "title", "book", "page", "rite", "habit", "option", "card", "slot",
  "mtype", "ctype", "race", "what", "honor", "peace",
  // quest chains (api/_lib/quest_texts.ts)
  "initiator", "receiver", "antagonist", "initiator_position", "receiver_position", "antagonist_position"];

function decode(s: string): string[] {
  const parts = s.split("|");
  const first = parts[0];
  return [first, ...parts.slice(1).map((p) => first.slice(0, p.charCodeAt(0) - 48) + p.slice(1))];
}
const toWord = ([type, props, forms]: [string, string, string]) =>
  new Word(type as WordType, decode(forms), new Properties(...props.split(",").filter(Boolean)));

let dict: Dictionary | null = null;
let names: Map<string, Word> | null = null;
let lexicon: Lexicon | null = null;
function load() {
  if (lexicon) return;
  dict = new Dictionary(VOCAB.map(toWord));
  names = new Map(NAMES.map((n) => { const w = toWord(n); return [w.forms[0], w] as [string, Word]; }));
  lexicon = new Lexicon();
  for (const [key, list] of Object.entries(PHRASES)) {
    for (const v of list) {
      const [src, tags] = typeof v === "string" ? [v, []] : v;
      lexicon.add(key, new Template(src, EXTERNALS), tags);
    }
  }
}

/** A game name (monster, artifact, companion, item, city) as a declinable word; unknown names stay as they are. */
export function nameForm(name: string): WordForm {
  load();
  const w = names!.get(name) ?? extraNames.get(name);
  return w ? new WordForm(w) : text(name);
}
export const knownName = (name: string) => { load(); return names!.has(name) || extraNames.has(name); };

const extraNames = new Map<string, Word>(), extraKeys = new Map<string, string>();
/**
 * A city renamed by a law: players give the genitive and prepositional forms, the other cases are declined by rules
 * (feminine for names ending in -а/-я). Inanimate, so the accusative is the nominative.
 */
export function registerPlaceName(name: string, forms: string[]) {
  const key = forms.join("|");
  if (!name || extraKeys.get(name) === key) return;
  const fem = /[ая]$/i.test(name);
  const r = nameWord(name, fem ? "f" : "m").forms;
  const ruled = (c: string) => r[typeCache("сущ").keys.findIndex((k) => k[2] === c)] ?? name;
  const cases = [name, forms[1] || ruled("рд"), ruled("дт"), name, ruled("тв"), forms[2] || ruled("пр")];
  if (extraNames.size > 500) { extraNames.clear(); extraKeys.clear(); }
  extraKeys.set(name, key);
  extraNames.set(name, casesForm(cases, fem ? "f" : "m", false).word);
}

/** A thing with a suffix that never changes: «Шлем из панциря (редкий)». */
export function withSuffix(f: WordForm, suffix: string): WordForm {
  if (!suffix) return f;
  return new WordForm(new Word(f.word.type, f.word.forms.map((x) => x + suffix), f.word.properties), f.properties);
}

const heroCache = new Map<string, WordForm>();
/** The hero's name declined by rules (players type any name). */
export function heroForm(h: { name: string; gender: "m" | "f" }): WordForm {
  const k = `${h.gender}:${h.name}`;
  let f = heroCache.get(k);
  if (!f) {
    if (heroCache.size > 2000) heroCache.clear();
    heroCache.set(k, f = new WordForm(nameWord(h.name, h.gender)));
  }
  return f;
}

/** A noun from its six singular case forms (им, рд, дт, вн, тв, пр), e.g. a Master's name; plural slots repeat them. */
export function casesForm(cases: string[], gender: "m" | "f" | "n" = "m", animate = true): WordForm {
  const idx: Record<string, number> = { "им": 0, "рд": 1, "дт": 2, "вн": 3, "тв": 4, "пр": 5 };
  const forms = typeCache("сущ").keys.map((k) => cases[idx[k[2] as string]] || cases[0]);
  return new WordForm(new Word("сущ", forms, new Properties(animate ? "од" : "но", gender === "f" ? "жр" : gender === "n" ? "ср" : "мр")));
}
/** «эмиссар Ильмар»: a declined head word followed by text that does not change */
export function titled(head: string, rest: string): WordForm { load(); return withSuffix(new WordForm(dict!.get(head).word), " " + rest); }

export type Var = WordForm | string | number;
function external(v: Var): WordForm {
  if (v instanceof WordForm) return v;
  if (typeof v === "number") return integer(v);
  return nameForm(v);
}

let random: () => number = Math.random;
/** the engine passes its own random source, so texts follow the seeded simulation in tests */
export function setSpeechRandom(r: () => number) { random = r; }

/**
 * Render a random variant of a lexicon key. Tags ("companion", "race:ELF") are the situation: by default the variants
 * matching the most tags win (utg nearest); with any=true every variant whose tags hold is equally likely.
 */
export function phrase(key: string, vars: Record<string, Var>, tags: string[] = [], any = false): string {
  load();
  const ext: Externals = {};
  for (const [k, v] of Object.entries(vars)) ext[k] = external(v);
  const list = any ? lexicon!.fitting(key, new Set(tags)) : lexicon!.nearest(key, new Set(tags));
  const t = list[Math.floor(random() * list.length)] ?? list[0];
  try {
    return t.substitute(ext, dict!);
  } catch (e) {
    // a broken template must never stop the game: show the source with plain substitutions
    return t.source.replace(/\[([^\]|]+)[^\]]*\]/g, (_, id: string) => ext[id.toLowerCase()]?.form ?? id);
  }
}

const TEMPLATES = new Map<string, Template>();
const DEFAULTS: Record<string, string> = { initiator: "незнакомец", receiver: "незнакомец", antagonist: "незнакомец",
  initiator_position: "город", receiver_position: "город", antagonist_position: "город" };
/** Render one template source (texts kept outside the lexicon, e.g. quest chains); missing actors get neutral words. */
export function render(src: string, vars: Record<string, Var | undefined>): string {
  load();
  let t = TEMPLATES.get(src);
  if (!t) { t = new Template(src, EXTERNALS); if (TEMPLATES.size < 2000) TEMPLATES.set(src, t); }
  const ext: Externals = {};
  for (const [k, v] of Object.entries(vars)) if (v !== undefined) ext[k] = external(v);
  for (const [k, w] of Object.entries(DEFAULTS)) if (!ext[k]) ext[k] = new WordForm(dict!.get(w).word);
  for (const k of t.uses()) if (!ext[k] && EXTERNALS.includes(k)) ext[k] = text("");
  try {
    return t.substitute(ext, dict!);
  } catch {
    return src.replace(/\[([^\]|]+)[^\]]*\]/g, (_, id: string) => ext[id.toLowerCase()]?.form ?? id);
  }
}

/** for tests: the dictionary, the lexicon and every template */
export function speechInternals() { load(); return { dict: dict!, lexicon: lexicon!, names: names! }; }
