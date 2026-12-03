// Port of utg words/logic/dictionary — https://github.com/the-tale/utg
// BSD-3-Clause, Copyright (c) 2014 Yaletski Aliaksei. See NOTICE.md.
import { CONSONANTS, REL_OF, RECORDS, RESTRICTED_KEY_PARTS, RESTRICTIONS, SCHEMA, VOWELS, WORD_TYPE_VALUE, type Rel, type WordType } from "./relations.js";

type Key = (string | null)[];

/** A set of grammatical properties: one value per relation; unspecified relations take the default (first) value. */
export class Properties {
  readonly data: Partial<Record<Rel, string>> = {};
  constructor(...items: (Properties | string | null | undefined)[]) {
    for (const it of items) {
      if (it == null) continue;
      if (typeof it === "string") {
        const rel = REL_OF[it];
        if (!rel) throw new Error(`utg: unknown property «${it}»`);
        this.data[rel] = it;
      } else Object.assign(this.data, it.data);
    }
  }
  get(rel: Rel): string { return this.data[rel] ?? RECORDS[rel][0]; }
  is(value: string): boolean { return this.get(REL_OF[value]) === value; }
  isSpecified(rel: Rel) { return rel in this.data; }
  clone(...items: (Properties | string | null | undefined)[]) { return new Properties(this, ...items); }
  rawKey(schema: Rel[]): string { return schema.map((r) => this.get(r)).join(","); }
  manhattan(): number { return (Object.keys(this.data) as Rel[]).filter((r) => this.data[r] !== RECORDS[r][0]).length; }
  equals(o: Properties) {
    const a = Object.keys(this.data), b = Object.keys(o.data);
    return a.length === b.length && a.every((r) => this.data[r as Rel] === o.data[r as Rel]);
  }
  toString() { return `(${Object.values(this.data).join(",")})`; }
}

// ---------- form keys (utg logic.py) ----------
function* keysGen(left: Key, right: Rel[], restr: Record<string, Rel[]>): Generator<Key> {
  if (!right.length) { yield []; return; }
  const [central, ...rest] = right;
  for (const used of left) {
    if (used !== null && restr[used]?.includes(central)) {
      for (const tail of keysGen([...left, null], rest, restr)) yield [null, ...tail];
      return;
    }
  }
  for (const rec of RECORDS[central]) for (const tail of keysGen([...left, rec], rest, restr)) yield [rec, ...tail];
}
function* rawKeysGen(key: Key, schema: Rel[]): Generator<string[]> {
  if (!key.length) { yield []; return; }
  const [h, ...kt] = key, [sh, ...st] = schema;
  for (const head of h !== null ? [h] : RECORDS[sh]) for (const tail of rawKeysGen(kt, st)) yield [head, ...tail];
}
function* fullKeysGen(schema: Rel[]): Generator<string[]> {
  if (!schema.length) { yield []; return; }
  const [sh, ...st] = schema;
  for (const rec of RECORDS[sh]) for (const tail of fullKeysGen(st)) yield [rec, ...tail];
}
function nearestKey(key: string[], available: Iterable<string[]>): string[] | null {
  let best: string[] | null = null, bestSim = -1;
  for (const av of available) {
    let sim = 0;
    for (let i = 0; i < key.length; i++) if (key[i] === av[i]) sim += 1 + 0.01 * i; // first elements in schema have less priority
    if (sim > bestSim) { bestSim = sim; best = av; }
  }
  return best;
}

interface TypeCache { keys: Key[]; raw: Map<string, number> }
const CACHES = new Map<WordType, TypeCache>();
/** Form keys of a word type (the order of forms in Word.forms) and the lookup "full key -> form index". */
export function typeCache(type: WordType): TypeCache {
  let c = CACHES.get(type);
  if (c) return c;
  const schema = SCHEMA[type];
  const parts = RESTRICTED_KEY_PARTS[type] ?? [];
  const keys: Key[] = [];
  for (const k of keysGen([], schema, RESTRICTIONS[type])) {
    if (parts.some((p) => p.every((v) => k.includes(v)))) continue;
    keys.push(k);
  }
  const raw = new Map<string, number>();
  const rawKeys = new Map<string, string[]>();
  keys.forEach((k, i) => { for (const rk of rawKeysGen(k, schema)) { raw.set(rk.join(","), i); rawKeys.set(rk.join(","), rk); } });
  for (const fk of fullKeysGen(schema)) {
    const s = fk.join(",");
    if (raw.has(s)) continue;
    const near = nearestKey(fk, rawKeys.values())!;
    raw.set(s, raw.get(near.join(","))!);
    rawKeys.set(s, fk);
  }
  c = { keys, raw };
  CACHES.set(type, c);
  return c;
}
export const formsCount = (type: WordType) => typeCache(type).keys.length;

// ---------- words ----------
export class Word {
  private _syllables?: number; private _fluent?: boolean;
  constructor(readonly type: WordType, readonly forms: string[], readonly properties: Properties = new Properties()) {
    const n = formsCount(type);
    if (forms.length !== n) throw new Error(`utg: word «${forms[0]}» has ${forms.length} forms instead of ${n}`);
  }
  form(props: Properties) { return this._form(new Properties(props, this.properties)); }
  _form(props: Properties) {
    const i = typeCache(this.type).raw.get(props.rawKey(SCHEMA[this.type]));
    return this.forms[i ?? 0];
  }
  normalForm() { return this.form(this.properties); }
  allForms(): WordForm[] { return typeCache(this.type).keys.map((k) => new WordForm(this, new Properties(...k))); }
  get numberOfSyllables() {
    return this._syllables ??= Math.max(1, [...this.forms[0]].filter((c) => VOWELS.has(c)).length);
  }
  /** a vowel of the base form disappears in other forms (сон — сна) */
  get hasFluentVowel() {
    if (this._fluent !== undefined) return this._fluent;
    const vow = (s: string) => [...s].filter((c) => VOWELS.has(c)).join("");
    const base = vow(this.forms[0]);
    return this._fluent = this.forms.slice(1).some((f) => f && !vow(f).startsWith(base));
  }
}

export class WordForm {
  readonly properties: Properties;
  readonly formProperties: Properties;
  private _form?: string;
  constructor(readonly word: Word, properties?: Properties, formProperties?: Properties) {
    this.properties = properties ? new Properties(properties, word.properties) : word.properties;
    this.formProperties = formProperties ? new Properties(formProperties, word.properties) : this.properties;
  }
  static getForm(word: Word, props: Properties) {
    const f = word._form(props);
    return props.is("загл") && f ? f[0].toUpperCase() + f.slice(1) : f;
  }
  get form() { return this._form ??= WordForm.getForm(this.word, this.formProperties); }
  get startsWithConsonantCluster() {
    const f = this.form;
    return CONSONANTS.has(f[0]) && (f.length === 1 || CONSONANTS.has(f[1]));
  }
}

function cmpForms(a: string[], b: string[]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return a.length - b.length;
}

/** All forms of all words; a template refers to a word by any of its forms. */
export class Dictionary {
  private data = new Map<string, WordForm>();
  constructor(words: Word[] = []) { for (const w of words) this.add(w); }
  add(word: Word) {
    for (const wf of word.allForms()) {
      const reg = this.data.get(wf.form);
      if (!reg) { this.data.set(wf.form, wf); continue; }
      const dt = WORD_TYPE_VALUE[wf.word.type] - WORD_TYPE_VALUE[reg.word.type];
      if (dt < 0) { this.data.set(wf.form, wf); continue; }
      if (dt > 0) continue;
      const df = cmpForms(wf.word.forms, reg.word.forms);
      if (df < 0) { this.data.set(wf.form, wf); continue; }
      if (df > 0) continue;
      if (wf.properties.manhattan() < reg.properties.manhattan()) this.data.set(wf.form, wf);
    }
  }
  has(text: string) { return this.data.has(text); }
  get(text: string): WordForm {
    const w = this.data.get(text);
    if (!w) throw new Error(`utg: no word «${text}» in the dictionary`);
    return w;
  }
}

// ---------- integers (utg constructors.py) ----------
const INT_CACHE = new Map<number, WordForm>();
/** A number as a word whose properties choose the agreement of nouns (1 монета, 2 монеты, 5 монет, 21 монета). */
export function integer(n: number): WordForm {
  let w = INT_CACHE.get(n);
  if (w) return w;
  const a = Math.abs(n);
  const props = a === 1e6 || a === 1e9 ? ["мн", "цмм"]
    : a === 1 ? ["ед", "цо"]
    : a === 2 || a === 3 || a === 4 ? ["мн", "цд"]
    : a % 100 >= 10 && a % 100 <= 19 ? ["мн", "цост"]
    : a % 10 === 1 ? ["мн", "цо"]
    : a % 10 >= 2 && a % 10 <= 4 ? ["мн", "цсд"]
    : ["мн", "цост"];
  w = new WordForm(new Word("целое", [String(n)], new Properties(...props)));
  if (INT_CACHE.size < 5000) INT_CACHE.set(n, w);
  return w;
}
/** A piece of text that never changes. */
export const text = (s: string) => new WordForm(new Word("текст", [s]));
