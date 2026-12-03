// Checks of the utg port and of every diary phrase: npm test runs it.
import { formsCount, integer, Properties, Word, WordForm } from "../api/_lib/utg/words.js";
import { Template } from "../api/_lib/utg/templates.js";
import { nameWord } from "../api/_lib/utg/names.js";
import { casesForm, EXTERNALS, heroForm, knownName, nameForm, phrase, registerPlaceName, render as renderText, speechInternals, titled, withSuffix } from "../api/_lib/speech.js";
import { QUEST_MESSAGES, QUEST_TITLES, REWARD_TEXTS, UPGRADE_TEXTS } from "../api/_lib/quest_texts.js";
import { PERSONS } from "../api/_lib/world.js";
import { PHRASES } from "../api/_lib/phrases.js";
import { ARTIFACTS, COMPANIONS, MOBS } from "../api/_lib/tale.js";
import { PLACES } from "../api/_lib/world.js";

let fails = 0;
const eq = (got: unknown, want: unknown, what: string) => {
  if (got !== want) { fails++; console.error(`FAIL ${what}: got «${got}», want «${want}»`); }
};
const ok = (cond: boolean, what: string) => { if (!cond) { fails++; console.error(`FAIL ${what}`); } };

// form layout identical to utg (counts from utg data.WORDS_CACHES)
for (const [t, n] of [["сущ", 18], ["прил", 101], ["мест", 48], ["гл", 20], ["прич", 148], ["целое", 1], ["текст", 1], ["предл", 3]] as const)
  eq(formsCount(t), n, `forms of ${t}`);

const { dict, lexicon } = speechInternals();
const render = (src: string, ext: Record<string, WordForm>) => new Template(src, Object.keys(ext)).substitute(ext, dict);
const ivan = heroForm({ name: "Иван", gender: "m" }), maria = heroForm({ name: "Мария", gender: "f" });
const mob = nameForm("Посмертный должник"), widow = nameForm("Сквозная вдова");

// agreement with the hero
eq(render("[Hero] [пал|hero] в бою.", { hero: ivan }), "Иван пал в бою.", "verb m");
eq(render("[Hero] [пал|hero] в бою.", { hero: maria }), "Мария пала в бою.", "verb f");
eq(render("[Hero] [выпил|hero] зелье и снова [бодрый|hero|крприл].", { hero: maria }), "Мария выпила зелье и снова бодра.", "short adjective");
eq(render("Теперь [он|hero] сильнее, за [ним|hero] присматривают.", { hero: maria }), "Теперь она сильнее, за ней присматривают.", "pronouns");
eq(render("[Companion] [отпущен|companion] на волю.", { companion: widow }), "Сквозная вдова отпущена на волю.", "short participle");
eq(render("К [hero|дт] пришла [mob] и [одолел|mob] [hero|вн].", { hero: maria, mob: widow }), "К Марии пришла Сквозная вдова и одолела Марию.", "cases");
// numerals
const coins = (n: number) => render("[coins] [монета|coins|вн]", { coins: integer(n) });
eq(coins(1), "1 монету", "1"); eq(coins(2), "2 монеты", "2"); eq(coins(5), "5 монет", "5");
eq(coins(11), "11 монет", "11"); eq(coins(21), "21 монету", "21"); eq(coins(24), "24 монеты", "24");
eq(render("[count] [карта|count]", { count: integer(3) }), "3 карты", "3 карты");
// animate accusative and prepositions
eq(render("[Hero] [одолел|hero] [mob|вн].", { hero: ivan, mob }), "Иван одолел Посмертного должника.", "animate accusative");
eq(render("[с|mob] [mob|тв]", { mob: nameForm("смоляной пузырь") }), "со смоляным пузырём", "со");
eq(render("[с|mob] [mob|тв]", { mob }), "с Посмертным должником", "с");
eq(render("[о|t] [t|пр]", { t: nameForm("обглоданная гайка") }), "об обглоданной гайке", "об");
// a city renamed by a law: the given genitive and prepositional, the rest by rules
registerPlaceName("Новоград", ["Новоград", "Новограда", "Новограде"]);
eq(render("из [t|рд], к [t|дт], [в|t] [t|пр]", { t: nameForm("Новоград") }), "из Новограда, к Новограду, в Новограде", "renamed city");
eq(render("[в|town] [town|пр]", { town: nameForm("Висячий Причал") }), "в Висячем Причале", "в");
// names typed by players
const nm = (n: string, g: "m" | "f", c: number) => nameWord(n, g).forms[c];
eq(nm("Иван", "m", 4), "Иваном", "Иваном"); eq(nm("Никита", "m", 3), "Никиту", "Никиту");
eq(nm("Мария", "f", 5), "Марии", "о Марии"); eq(nm("Любовь", "f", 4), "Любовью", "Любовью");
eq(nm("Кармен", "f", 1), "Кармен", "Кармен"); eq(nm("Хромой Гром", "m", 1), "Хромого Грома", "Хромого Грома");
eq(nm("Анна Петрова", "f", 1), "Анны Петровой", "Петровой"); eq(nm("Сергей", "m", 5), "Сергее", "Сергее");
eq(nm("Bob", "m", 1), "Bob", "латиница");
eq(withSuffix(nameForm("Печать отсроченного праха"), " (редкий)").word.forms[3], "Печать отсроченного праха (редкий)", "suffix");

// every game name is in the dictionary
for (const m of MOBS) { ok(knownName(m[0]), `mob ${m[0]}`); for (const it of m[3]) ok(knownName(it), `loot ${it}`); }
for (const a of ARTIFACTS) ok(knownName(a[0]), `artifact ${a[0]}`);
for (const c of COMPANIONS) ok(knownName(c[0]), `companion ${c[0]}`);
for (const p of PLACES) ok(knownName(p.name), `city ${p.name}`);

// every template parses, its words are in the dictionary and it renders for both genders
const sample = (h: WordForm): Record<string, WordForm | string | number> => ({
  hero: h, mob: "Сквозная вдова", companion: "Гадалка по облакам", actor: h, killer: "Посмертный должник",
  artifact: "Шлем из панциря облачного краба", item: "пуговица с гербом банка", old: "Ржавый тесак", town: "Дымная Верфь",
  coins: 7, exp: 12, level: 5, energy: 10, hp: 30, power: 14, value: 3, count: 4, price: 20,
  ability: "Тычок", title: "Доставить письмо", book: "Книга ветров", page: "Глава первая", rite: "молитва", habit: "миролюбец",
  option: "помочь", card: "Чудо", slot: "шлем", mtype: "недоупокоенные", ctype: "двуногие с мнением", race: "туманница",
  what: "помогла путнику", honor: "честная", peace: "миролюбивая",
});
let n = 0;
const out: string[] = [];
for (const key of Object.keys(PHRASES)) {
  for (const t of lexicon.templates(key)) {
    for (const h of [ivan, maria]) {
      const vars = sample(h);
      const ext: Record<string, WordForm> = {};
      for (const [k, v] of Object.entries(vars)) ext[k] = v instanceof WordForm ? v : typeof v === "number" ? integer(v) : nameForm(v);
      for (const w of t.words(EXTERNALS)) ok(dict.has(w), `${key}: no word «${w}»`);
      for (const u of t.uses()) ok(EXTERNALS.includes(u) || dict.has(u), `${key}: unknown «${u}»`);
      let s = "";
      try { s = t.substitute(ext, dict); } catch (e) { ok(false, `${key}: ${(e as Error).message} in ${t.source}`); continue; }
      ok(!/[\[\]]|undefined/.test(s), `${key}: leftover in «${s}»`);
      if (process.env.SHOW) out.push(`${key}: ${s}`);
      n++;
    }
  }
}
// quest chain texts: every template renders with people, an emissary, and with missing actors
const quests: string[] = [...Object.values(QUEST_TITLES), ...Object.values(UPGRADE_TEXTS)];
for (const group of [QUEST_MESSAGES, REWARD_TEXTS]) for (const m of Object.values(group)) for (const v of Object.values(m)) quests.push(...(Array.isArray(v) ? v : [v]));
const pf = PERSONS.find((p) => p.gender === "f")!, pm = PERSONS.find((p) => p.gender === "m")!;
for (const src of quests) {
  for (const [hero, init, recv] of [[ivan, casesForm(pf.name, "f"), casesForm(pm.name, "m")], [maria, titled("эмиссар", "Ильмар"), undefined]] as const) {
    const s = renderText(src, { hero, initiator: init, receiver: recv, antagonist: "Посмертный должник", receiver_position: "Висячий Причал",
      initiator_position: "Дымная Верфь", antagonist_position: "Ржавое Гнездо", coins: 3, artifact: "Ржавый тесак" });
    ok(!/[\[\]]|undefined/.test(s) && s.length > 3, `quest text «${src}» → «${s}»`);
    for (const id of new Template(src, EXTERNALS).words(EXTERNALS)) ok(dict.has(id), `quest text: no word «${id}»`);
    if (process.env.SHOW) out.push(`QUEST: ${s}`);
    n++;
  }
}
eq(renderText("[Initiator] [получил|initiator] посылку", { initiator: casesForm(pf.name, "f") }), `${pf.name[0]} получила посылку`, "person agreement");
eq(renderText("[Initiator] шепчет [hero|дт]", { initiator: titled("эмиссар", "Ильмар"), hero: maria }), "Эмиссар Ильмар шепчет Марии", "emissary");
ok(phrase("FLAVOR", { hero: maria, companion: "Гадалка по облакам" }, ["companion"]).length > 0, "phrase()");
if (out.length) console.log(out.join("\n"));
if (fails) { console.error(`${fails} lexicon checks failed`); process.exit(1); }
console.log(`lexicon: ${n} phrase renders ok`);
