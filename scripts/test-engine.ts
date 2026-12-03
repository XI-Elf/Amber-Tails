// Engine checks: run with `npm test`. Plain assertions, no framework.
import { CARDS, newHero, step, useCard, migrate, gearPower, TICK_SEC, normalActionPrice, pendingPick, pickArchetype, pickClass, heroClassOptions, abilityChoices, heroAttack, type HeroState, type Artifact } from "../api/_lib/engine.js";
import { SLOTS } from "../api/_lib/tale.js";
import { PLACES } from "../api/_lib/world.js";
const TOWN_A = PLACES[0].name, TOWN_B = PLACES[1].name;

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}
const cardId = (effect: string, pred: (c: typeof CARDS[number]) => boolean = () => true) => CARDS.findIndex((c) => c.effect === effect && pred(c));
function grown(level = 12, ticks = 0): HeroState {
  const h = newHero("Тест", "m", 0);
  for (let i = 0; i < ticks; i++) step(h, i * TICK_SEC * 1000);
  return h;
}
function give(h: HeroState, id: number) { h.cards.push(id); h.cardMeta!.push(null); return h.cards.length - 1; }
const T = 1e12;

// 1. GetArtifact never makes equipment worse
for (let n = 0; n < 300; n++) {
  const h = grown(1, 3000);
  const before = h.equipment.map((a) => a?.power ?? 0);
  for (const type of [1, 2, 3]) {
    const err = useCard(h, give(h, cardId("GetArtifact", (c) => c.args.includes(`type=${type}`))), T);
    if (err) { check("GetArtifact error", false, err); continue; }
  }
  const worse = h.equipment.some((a, i) => (a?.power ?? 0) < before[i]);
  check("GetArtifact keeps or improves every slot", !worse, JSON.stringify([before, h.equipment.map((a) => a?.power ?? 0)]));
}

// 2. Teleport on a HUNT quest does not reset progress and is not consumed
{
  const h = grown(1, 0);
  h.level = 5; h.mode = "travel";
  h.quest = { type: "HUNT", title: "Охота", length: 3, progress: 2, reward: 10, huntMob: "x", huntLeft: 1 };
  for (const eff of ["ShortTeleport", "LongTeleport"]) {
    const n = h.cards.length;
    const err = useCard(h, give(h, cardId(eff)), T);
    check(`${eff} on hunt refused`, !!err && h.quest!.progress === 2 && h.cards.length === n + 1, String(err));
    h.cards.pop(); h.cardMeta!.pop();
  }
  h.quest = { type: "DELIVERY", title: "Доставка", length: 30, progress: 5, reward: 10, town: TOWN_A, choice: { habit: "honor", options: ["a", "b"], at: 15 } };
  check("ShortTeleport to key point", useCard(h, give(h, cardId("ShortTeleport")), T) === null && h.quest!.progress === 15);
}

// 3. Every card either works or returns a reason; none throws; hand stays aligned
for (let n = 0; n < 40; n++) {
  const h = grown(1, 2000 + n * 300);
  for (let id = 0; id < CARDS.length; id++) {
    const i = give(h, id);
    let err: string | null = null;
    try { err = useCard(h, i, T + id); } catch (e) { check(`card ${CARDS[id].effect} throws`, false, String((e as Error).stack)); continue; }
    if (err) { h.cards.splice(i, 1); h.cardMeta!.splice(i, 1); }
    check("hand aligned", h.cards.length === h.cardMeta!.length);
    for (let k = 0; k < 30; k++) step(h, T + id * 1000 + k * 15000);
  }
}
{
  // "politics" cards produce world actions
  const h = grown(1, 1000);
  h.mode = "travel"; h.quest = { type: "DELIVERY", title: "x", length: 10, progress: 1, reward: 1, town: TOWN_A };
  check("AddPoliticPower", useCard(h, give(h, cardId("AddPoliticPower")), T) === null && (h.quest!.powerBonus || 0) > 0);
  check("GiveStability", useCard(h, give(h, cardId("GiveStability")), T) === null && h.worldOutbox!.some((a) => a.kind === "stability"));
  check("QuestForPlace", useCard(h, give(h, cardId("QuestForPlace")), T, `help:${TOWN_B}`) === null && h.quest!.town === TOWN_B && h.quest!.placeId === 1);
  check("AddClansPoints needs a clan", useCard(h, give(h, cardId("AddClansPoints")), T) !== null);
  check("CreateClan makes the hero its leader", useCard(h, give(h, cardId("CreateClan")), T, "ЯС:Янтарные Стражи") === null
    && !!h.clanId && h.worldOutbox!.some((a: any) => a.kind === "clan" && a.op === "create" && a.id === h.clanId));
  check("AddClansPoints goes to the hero's guild", useCard(h, give(h, cardId("AddClansPoints")), T) === null
    && h.worldOutbox!.some((a: any) => a.kind === "clan" && a.op === "points" && a.clanId === h.clanId));
  check("QuestForEmissary needs an emissary", useCard(h, give(h, cardId("QuestForEmissary")), T, "help:999") !== null);
  h.cards = []; h.cardMeta = [];
  h.companion = { idx: 0, name: "Тестовый", type: "животные", hp: 10, maxHp: 10, coherence: 50, abilities: [], dedication: 1 };
  check("FreezeCompanion gives a card back", useCard(h, give(h, cardId("FreezeCompanion")), T) === null && !h.companion && h.cards.length === 1 && h.cardMeta![0]?.companionIdx === 0);
  check("…and the card brings it back", useCard(h, 0, T) === null && h.companion?.idx === 0);
  check("ChangeItemOfExpenditure", useCard(h, give(h, cardId("ChangeItemOfExpenditure")), T, "EXPERIENCE") === null && h.nextSpending === "EXPERIENCE");
  check("ChangePreference", useCard(h, give(h, cardId("ChangePreference")), T, "risk:VERY_HIGH") === null && h.prefs.risk === "VERY_HIGH");
}

// 4. THICK: health follows the ability, also after a reset
{
  const h = grown(1, 0);
  const base = h.maxHp;
  h.abilityPoints = 1; h.choices = ["THICK"];
  (h as any).abilities.THICK = 0;
  delete h.abilities.THICK;
  const { learnAbility } = await import("../api/_lib/engine.js");
  learnAbility(h, "THICK", T, true);
  check("THICK raises max health at once", h.maxHp > base, `${base} → ${h.maxHp}`);
  useCard(h, give(h, cardId("ResetAbilities")), T);
  check("reset removes THICK health", h.maxHp === base);
}

// 5. Migration of a v2 hero
{
  const v2: any = { v: 2, name: "Старый", gender: "m", race: "ELF", archetype: "NEUTRAL", level: 8, exp: 0, hp: 50, maxHp: 145, gold: 15000, energy: 10,
    habits: { honor: 0, peace: 0 }, abilities: { HIT: 1 }, abilityPoints: 0, choices: [], equipment: SLOTS.map(() => ({ name: "Меч", slot: 0, power: 8, phys: 0.5 })),
    potions: 2, inventory: [], mode: "fight", prevMode: "travel", modeTicks: 0, town: TOWN_A, quest: null,
    monster: { name: "m", type: "t", mob: 0, level: 8, hp: 10, maxHp: 10, atk: 5, abilities: { HIT: 1 }, fx: { rage: [], miss: [], init: [], dot: [], stun: 0 } },
    heroFx: { rage: [], miss: [], init: [], dot: [], stun: 0 }, companion: null, companionWait: 0, cards: [1, 2], cardTicks: 0, collection: [],
    stats: { kills: 0, quests: 0, deaths: 0, goldEarned: 0, ticks: 100, companionsLost: 0, cardsUsed: 0 }, diary: [] };
  const h = migrate(v2);
  check("migrate v3", h.v === 3 && h.maxHp === 850 && h.hp === Math.round(850 * 50 / 145) && h.cardMeta!.length === 2 && h.prefs.religion === "INCENSE" && !h.monster);
  check("migrated gear has integrity", (h.equipment[0] as Artifact).maxIntegrity! > 0);
  for (let i = 0; i < 5000; i++) step(h, T + i * 15000);
  check("old gold gets spent", h.gold < 15000, String(h.gold));
}

// 6. Balance over 3 days: heroes sometimes die, gold does not pile up
{
  let deaths = 0, maxGold = 0;
  for (let n = 0; n < 6; n++) {
    const h = grown(1, 0);
    for (let i = 0; i < 3 * 5760; i++) { step(h, i * 15000); maxGold = Math.max(maxGold, h.gold / normalActionPrice(h.level)); }
    deaths += h.stats.deaths;
    check("gear grows", gearPower(h) > 50);
  }
  check("some deaths in 18 hero-days", deaths >= 3 && deaths <= 80, String(deaths));
  check("gold stays within a few spendings", maxGold < 8, maxGold.toFixed(1));
}

// 7. Archetype at level 3, class at level 13
{
  const h = newHero("Новичок", "f", 0);
  check("new hero has no archetype", h.archetype === "" && !h.heroClass && pendingPick(h) === null);
  check("archetype not before level 3", !!pickArchetype(h, "MAGICAL", T, true));
  h.level = 3;
  check("level 3 asks for archetype", pendingPick(h) === "archetype");
  check("class not before level 13", !!pickClass(h, "BATTLEMAGE", T, true));
  check("unknown archetype refused", !!pickArchetype(h, "NOPE", T, true));
  check("archetype picked", pickArchetype(h, "MAGICAL", T, true) === null && h.archetype === "MAGICAL" && pendingPick(h) === null);
  h.level = 13; h.abilities = { HIT: 1, FIREBALL: 3, POISON_CLOUD: 1, REGENERATION: 1 };
  const opts = heroClassOptions(h).map((c) => c.id);
  check("class options follow abilities", opts[0] === "BATTLEMAGE" && opts.includes("HEALER") && !opts.includes("SAGE"), opts.join());
  check("class of another archetype refused", !!pickClass(h, "BERSERKER", T, true));
  const atk = heroAttack(h);
  check("class picked", pickClass(h, "BATTLEMAGE", T, true) === null && h.heroClass === "BATTLEMAGE" && pendingPick(h) === null);
  check("battle mage hits harder", heroAttack(h) > atk, `${atk} -> ${heroAttack(h)}`);
  // ability offers lean to the class
  h.abilities = { HIT: 1 }; h.abilityPoints = 1;
  const share = (x: HeroState) => {
    let keys = 0, total = 0;
    for (let i = 0; i < 1000; i++) for (const id of abilityChoices(x)) { total++; if (["FIREBALL", "POISON_CLOUD", "FREEZING", "CRITICAL_HIT"].includes(id)) keys++; }
    return keys / total;
  };
  const withClass = share(h), plain = share({ ...h, archetype: "", heroClass: null });
  check("class abilities offered more often", withClass > plain * 1.7, `${plain.toFixed(2)} -> ${withClass.toFixed(2)}`);
}
{
  // the hero decides himself after a day
  const h = newHero("Сам", "m", 0);
  h.level = 3; h.pickDue = h.stats.ticks + 10; h.abilities = { HIT: 1, SIDESTEP: 2, NINJA: 1 };
  for (let i = 0; i < 20; i++) step(h, T + i * 15000);
  check("auto archetype by abilities", h.archetype === "NEUTRAL", h.archetype);
  h.level = 13; h.pickDue = h.stats.ticks + 5;
  for (let i = 0; i < 10; i++) step(h, T + i * 15000);
  check("auto class by abilities", h.heroClass === "DUELIST", String(h.heroClass));
  // the preference card changes the archetype and drops the class
  const err = useCard(h, give(h, cardId("ChangePreference")), T, "archetype:PHYSICAL");
  check("archetype card resets class", !err && h.archetype === "PHYSICAL" && !h.heroClass && pendingPick(h) === "class", String(err));
  const low = newHero("Юный", "m", 0);
  check("archetype card refused before level 3", !!useCard(low, give(low, cardId("ChangePreference")), T, "archetype:PHYSICAL"));
}
{
  // old heroes: archetype from registration dropped below level 3, kept above; class offered from level 13
  const base = () => { const h: any = newHero("Старый", "m", 0); delete h.classV; delete h.heroClass; h.archetype = "PHYSICAL"; return h; };
  const a = base(); a.level = 2; migrate(a);
  const b = base(); b.level = 8; migrate(b);
  const c = base(); c.level = 20; migrate(c);
  check("migrate: level 2 loses archetype", a.archetype === "" && pendingPick(a) === null);
  check("migrate: level 8 keeps archetype", b.archetype === "PHYSICAL" && pendingPick(b) === null);
  check("migrate: level 20 is offered a class", c.archetype === "PHYSICAL" && pendingPick(c) === "class" && c.pickDue > c.stats.ticks);
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
