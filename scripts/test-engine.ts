// Engine checks: run with `npm test`. Plain assertions, no framework.
import { CARDS, newHero, newQuest, step, useCard, migrate, gearPower, TICK_SEC, normalActionPrice, type HeroState, type Artifact } from "../api/_lib/engine.js";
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

// 2. Teleport finishes the current move of a quest chain; it is refused when the hero is not moving
{
  let tested = 0;
  for (let n = 0; n < 50 && tested < 5; n++) {
    const h = grown(1, 0);
    h.level = 5;
    if (!newQuest(h, T)) continue;
    for (let i = 0; i < 5 && h.mode === "travel" && h.quest && h.quest.task?.k !== "move"; i++) step(h, T + i * 15000);
    if (h.mode !== "travel" || h.quest?.task?.k !== "move") continue;
    const task = h.quest!.task;
    check("ShortTeleport to key point", useCard(h, give(h, cardId("ShortTeleport")), T) === null && !h.quest!.task
      && (task.stop < 1 ? h.quest!.pos!.road?.[1] === task.to : h.quest!.pos!.at === task.to));
    h.quest!.task = { k: "wait", type: "chatting", left: 3, prob: 0 };
    const n0 = h.cards.length;
    check("Teleport refused while not moving", !!useCard(h, give(h, cardId("LongTeleport")), T) && h.cards.length === n0 + 1);
    tested++;
  }
  check("quests with a move to teleport", tested === 5, String(tested));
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
  check("QuestForPlace", useCard(h, give(h, cardId("QuestForPlace")), T, `help:${TOWN_B}`) === null && h.quest!.target?.placeId === 1 && !!h.quest!.kb);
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
{
  const a = newHero("Крылан", "m", T, "HUMAN"); (a as any).race = "WINGED"; a.prefs.religion = "MEDITATION";
  const b = newHero("Чердачница", "f", T, "HUMAN"); (b as any).race = "ATTIC"; b.prefs.religion = "PRAY";
  migrate(a); migrate(b);
  check("retired races move to standard ones", a.race === "ELF" && a.prefs.religion === "INCENSE" && b.race === "HALFLING" && b.prefs.religion === "PRAY");
  check("halfling hero can be created", newHero("Пип", "m", T, "HALFLING").race === "HALFLING");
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

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
