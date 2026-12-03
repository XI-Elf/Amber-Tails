// Rule-based declension of names typed by players (hero names), for words that are not in the generated dictionary.
// Our own addition to the utg port: pymorphy is not available at runtime, so common Russian name patterns are covered by rules.
import { Properties, Word, WordForm, typeCache } from "./words.js";

const CYR = /^[А-Яа-яЁё]+$/;
const HUSHING = new Set("гкхжшщч");
const SOFT_HUSH = new Set("жшщчц");

/** six singular case forms (им, рд, дт, вн, тв, пр) of one word of a personal name */
function declineWord(w: string, female: boolean, last: boolean): string[] {
  const same = [w, w, w, w, w, w];
  if (!CYR.test(w) || w.length < 2) return same;
  const low = w.toLowerCase();
  const stem = w.slice(0, -1), end = low[low.length - 1], prev = low[low.length - 2];
  // surnames: Петров, Петрова; Пушкин, Пушкина
  if (/(ов|ев|ёв|ин|ын)$/.test(low) && !female && last && w[0] === w[0].toUpperCase() && low.length > 4)
    return [w, w + "а", w + "у", w + "а", w + "ым", w + "е"];
  if (/(ова|ева|ёва|ина|ына)$/.test(low) && female && last && low.length > 5)
    return [w, stem + "ой", stem + "ой", stem + "у", stem + "ой", stem + "ой"];
  // adjective-like: Хромой, Рыжий, Косая
  if (/(ый|ой)$/.test(low) && !female && low.length > 3) {
    const s = w.slice(0, -2), soft = HUSHING.has(low[low.length - 3]);
    return [w, s + "ого", s + "ому", s + "ого", s + (soft ? "им" : "ым"), s + "ом"];
  }
  if (/ий$/.test(low) && !female && low.length > 4 && HUSHING.has(low[low.length - 3])) {
    const s = w.slice(0, -2);
    return [w, s + "ого", s + "ому", s + "ого", s + "им", s + "ом"];
  }
  if (/(ая|яя)$/.test(low) && female && low.length > 3) {
    const s = w.slice(0, -2), soft = low.endsWith("яя");
    return [w, s + (soft ? "ей" : "ой"), s + (soft ? "ей" : "ой"), s + (soft ? "юю" : "ую"), s + (soft ? "ей" : "ой"), s + (soft ? "ей" : "ой")];
  }
  if (end === "а") {
    const y = HUSHING.has(prev) ? "и" : "ы";
    const o = SOFT_HUSH.has(prev) ? "ей" : "ой";
    return [w, stem + y, stem + "е", stem + "у", stem + o, stem + "е"];
  }
  if (end === "я") {
    if (prev === "и") return [w, stem + "и", stem + "и", stem + "ю", stem + "ей", stem + "и"]; // Мария
    return [w, stem + "и", stem + "е", stem + "ю", stem + "ей", stem + "е"];
  }
  if (female) {
    if (end === "ь") return [w, stem + "и", stem + "и", w, w + "ю", stem + "и"]; // Любовь, Нинель
    return same; // Кармен, Элис
  }
  if (end === "й") {
    const pr = prev === "и" ? "и" : "е"; // Василий — о Василии
    return [w, stem + "я", stem + "ю", stem + "я", stem + "ем", stem + pr];
  }
  if (end === "ь") return [w, stem + "я", stem + "ю", stem + "я", stem + "ем", stem + "е"];
  if ("оеиуюэы".includes(end)) return same; // Марио, Бенедикт-Луи…
  // a consonant: Иван, Гром, Чиж (тв -ем after ж/ш/ч/щ/ц when unstressed — we pick -ом after к/г/х and hard ones)
  const o = SOFT_HUSH.has(end) ? "ем" : "ом";
  return [w, w + "а", w + "у", w + "а", w + o, w + "е"];
}

/** A personal name as a noun word (singular, animate) declined by rules. */
export function nameWord(name: string, gender: "m" | "f"): Word {
  const female = gender === "f";
  const parts = name.split(/(\s+|-)/);
  const wordsIdx = parts.map((p, i) => (/^\s+$|^-$/.test(p) ? -1 : i)).filter((i) => i >= 0);
  const lastIdx = wordsIdx[wordsIdx.length - 1];
  const declined = parts.map((p, i) => (wordsIdx.includes(i) ? declineWord(p, female, i === lastIdx) : null));
  const caseForm = (c: number) => parts.map((p, i) => declined[i]?.[c] ?? p).join("");
  const CASE_IDX: Record<string, number> = { "им": 0, "рд": 1, "дт": 2, "вн": 3, "тв": 4, "пр": 5 };
  // a person has no plural of its own: plural slots repeat the singular ones
  const forms = typeCache("сущ").keys.map((k) => caseForm(CASE_IDX[k[2] as string] ?? 0));
  return new Word("сущ", forms, new Properties("од", female ? "жр" : "мр"));
}

export const nameForm = (name: string, gender: "m" | "f") => new WordForm(nameWord(name, gender));
