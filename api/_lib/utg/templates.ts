// Port of utg templates/transformators/lexicon — https://github.com/the-tale/utg
// BSD-3-Clause, Copyright (c) 2014 Yaletski Aliaksei. See NOTICE.md.
//
// Template syntax: text with substitutions in square brackets, [id|dependency|dependency...]:
//   id — an external (hero, mob, coins...) or any form of a dictionary word (пал, монета, его);
//        a capital first letter capitalizes the result: [Hero];
//   dependency — an external whose properties the word takes (gender, number, numeral agreement)
//        or a comma list of properties: рд, мн, тв,мн ...
// Examples: «[Hero] [пал|hero] в бою», «[coins] [монета|coins|вн]», «[с|mob] [mob|тв]».
import { CONSONANTS, NOT_J_VOWELS, REL_OF } from "./relations.js";
import { Dictionary, Properties, WordForm, type Word } from "./words.js";

// ---------- transformators: how a master word changes a slave word ----------
function prepositionAny(props: Properties, slave: Word, master: WordForm): Properties {
  const s = slave.normalForm();
  const m = master.form;
  if (!m) return props;
  if (CONSONANTS.has(s[s.length - 1])) {
    // во сне, ко мне: before a one-syllable word with a consonant cluster and a fluent vowel
    if (master.startsWithConsonantCluster && master.word.numberOfSyllables === 1 && master.word.hasFluentVowel) return props.clone("алт");
    // во власти, со словами: в/с before a cluster that starts with the same consonant
    if ((s === "в" || s === "с") && s === m[0].toLowerCase() && master.startsWithConsonantCluster) return props.clone("алт");
    return props;
  }
  // обо мне, обо всём; об + a vowel (не йотированная)
  if (s === "о" && ["всех", "мне", "всём", "что", "всей"].includes(m)) return props.clone("спц");
  if (NOT_J_VOWELS.has(m[0])) return props.clone("алт");
  return props;
}

function nounInteger(props: Properties): Properties {
  const f = props.get("INTEGER_FORM");
  if (props.is("сзв")) return props.clone("нс", f === "цо" ? "ед" : "мн");
  const nom = props.is("им"), acc = props.is("вн");
  switch (f) {
    case "цо": return props.clone("нс", "ед");
    case "цд":
      if (nom || (acc && props.is("но"))) return props.clone("нс", "ед", "рд");
      return props.clone("счт", "мн");
    case "цсд":
      if (nom || acc) return props.clone("нс", "ед", "рд");
      return props.clone("счт", "мн");
    case "цост":
      if (nom || acc) return props.clone("счт", "мн", "рд");
      return props.clone("счт", "мн");
    case "цмм": return props.clone("счт", "мн", "рд");
  }
  throw new Error(`utg: unknown integer form ${f}`);
}
function adjectiveInteger(props: Properties): Properties {
  const f = props.get("INTEGER_FORM");
  if (props.is("сзв")) return props.clone(f === "цо" ? "ед" : "мн");
  const nom = props.is("им"), acc = props.is("вн");
  switch (f) {
    case "цо": return props.clone("ед");
    case "цд":
      if (nom || acc) return props.is("жр") ? props.clone("мн", "им") : props.clone("мн", "рд");
      return props.clone("мн");
    case "цсд":
    case "цост":
      if (nom || acc) return props.clone(f === "цсд" ? "ед" : "мн", "рд");
      return props.clone("мн");
    case "цмм": return props.clone("мн", "рд");
  }
  throw new Error(`utg: unknown integer form ${f}`);
}

function transform(slave: Word, props: Properties, master: WordForm): Properties {
  if (slave.type === "предл") return prepositionAny(props, slave, master);
  if (master.word.type === "целое") {
    if (slave.type === "сущ" || slave.type === "мест") return nounInteger(props);
    if (slave.type === "прил" || slave.type === "гл" || slave.type === "прич") return adjectiveInteger(props);
  }
  return props;
}

// ---------- templates ----------
export type Externals = Record<string, WordForm>;

class Substitution {
  constructor(readonly id: string, readonly deps: (string | Properties)[]) {}
  static parse(variable: string, externals: Set<string>): Substitution {
    const slugs = variable.slice(1, -1).split("|");
    if (!slugs[0]) throw new Error(`utg: wrong substitution ${variable}`);
    const id = slugs[0].trim();
    const deps: (string | Properties)[] = [];
    for (const raw of slugs.slice(1)) {
      const slug = raw.toLowerCase().trim();
      if (externals.has(slug)) { deps.push(slug); continue; }
      const props = slug.split(",").map((x) => x.trim()).filter(Boolean);
      for (const p of props) if (!REL_OF[p]) throw new Error(`utg: unknown property «${p}» in ${variable}`);
      deps.push(new Properties(...props));
    }
    if (id[0] !== id[0].toLowerCase()) deps.push(new Properties("загл"));
    return new Substitution(id.toLowerCase(), deps);
  }
  text(externals: Externals, dict: Dictionary): string {
    const base = externals[this.id] ?? dict.get(this.id);
    const list: Properties[] = [];
    const masters: WordForm[] = [];
    for (const d of this.deps) {
      if (typeof d !== "string") { list.push(d); continue; }
      const ext = externals[d];
      if (!ext) throw new Error(`utg: external «${d}» is not given`);
      list.push(ext.properties); masters.push(ext);
    }
    list.push(base.word.properties);
    let props = base.properties.clone(...list);
    for (const m of masters) props = transform(base.word, props, m);
    return WordForm.getForm(base.word, props);
  }
}

const VARIABLE = /\[[^\]]+\]/g;
export class Template {
  private parts: string[] = [];
  private subs: Substitution[] = [];
  constructor(readonly source: string, externals: Iterable<string>) {
    const ext = new Set(externals);
    let last = 0;
    for (const m of source.matchAll(VARIABLE)) {
      this.parts.push(source.slice(last, m.index));
      this.subs.push(Substitution.parse(m[0], ext));
      last = m.index! + m[0].length;
    }
    this.parts.push(source.slice(last));
  }
  /** ids of words the dictionary must have (not externals) */
  words(externals: Iterable<string>) { const e = new Set(externals); return this.subs.map((s) => s.id).filter((id) => !e.has(id)); }
  /** externals the template uses */
  uses() { const s = new Set<string>(); for (const x of this.subs) { s.add(x.id); for (const d of x.deps) if (typeof d === "string") s.add(d); } return s; }
  substitute(externals: Externals, dict: Dictionary): string {
    let out = this.parts[0];
    this.subs.forEach((s, i) => { out += s.text(externals, dict) + this.parts[i + 1]; });
    return out;
  }
}

/** Templates by key; a template may require restrictions (tags of the situation) and the closest match wins. */
export class Lexicon {
  private data = new Map<string, { t: Template; r: Set<string> }[]>();
  add(key: string, template: Template, restrictions: Iterable<string> = []) {
    let list = this.data.get(key);
    if (!list) this.data.set(key, list = []);
    list.push({ t: template, r: new Set(restrictions) });
  }
  has(key: string) { return this.data.has(key); }
  keys() { return [...this.data.keys()]; }
  templates(key: string) { return (this.data.get(key) ?? []).map((x) => x.t); }
  /** every template whose restrictions all hold (utg get_templates) */
  fitting(key: string, restrictions: Set<string>): Template[] {
    const list = this.data.get(key);
    if (!list) throw new Error(`utg: unknown lexicon key ${key}`);
    return list.filter(({ r }) => [...r].every((x) => restrictions.has(x))).map(({ t }) => t);
  }
  /** utg get_random_nearest_template: among templates whose restrictions all hold, those matching the most restrictions */
  nearest(key: string, restrictions: Set<string>): Template[] {
    const list = this.data.get(key);
    if (!list) throw new Error(`utg: unknown lexicon key ${key}`);
    let best = -1;
    const fit: [Template, number][] = [];
    for (const { t, r } of list) {
      if (![...r].every((x) => restrictions.has(x))) continue;
      const d = [...r].filter((x) => restrictions.has(x)).length;
      if (d > best) best = d;
      fit.push([t, d]);
    }
    return fit.filter(([, d]) => d === best).map(([t]) => t);
  }
}
