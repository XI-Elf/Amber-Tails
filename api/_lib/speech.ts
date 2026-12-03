// Diary and journal texts: the utg engine (api/_lib/utg) + our phrases (api/_lib/phrases.ts) + the generated dictionary.
//   phrase("BATTLE_VICTORY", { hero: heroForm(h), mob: "Посмертный должник", exp: 12, coins: 5 })
// A string var is a game name from the dictionary (declined) or else plain text; a number agrees with nouns ([монета|coins]).
import { NAMES, VOCAB } from "./lexicon_data.js";
import { PHRASES } from "./phrases.js";
import { nameWord } from "./utg/names.js";
import { Lexicon, Template, type Externals } from "./utg/templates.js";
import { Dictionary, integer, Properties, text, Word, WordForm } from "./utg/words.js";
import type { WordType } from "./utg/relations.js";

export const EXTERNALS = ["hero", "mob", "companion", "actor", "killer", "artifact", "item", "old", "town", "coins", "exp", "level",
  "energy", "hp", "power", "value", "count", "price", "ability", "title", "book", "page", "rite", "habit", "option", "card", "slot",
  "mtype", "ctype", "race", "what", "honor", "peace"];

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
  const w = names!.get(name);
  return w ? new WordForm(w) : text(name);
}
export const knownName = (name: string) => { load(); return names!.has(name); };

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

/** for tests: the dictionary, the lexicon and every template */
export function speechInternals() { load(); return { dict: dict!, lexicon: lexicon!, names: names! }; }
