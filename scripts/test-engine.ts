// Engine checks: run with `npm test`. Plain assertions, no framework.
import { CARDS, newHero, step, useCard, migrate, gearPower, TICK_SEC, normalActionPrice, type HeroState, type Artifact,
  contentLevel, CONTENT_LEVEL_ABOVE, artifactEffect, bagSize, MOD, heroBattleAbilities, heroAttack, newQuest } from "../api/_lib/engine.js";
import { ARTIFACTS, ARTIFACT_EFFECTS, COMPANION_ABILITIES, SLOTS } from "../api/_lib/tale.js";
import { PERSONS, PLACES } from "../api/_lib/world.js";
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
  h.nextSpending = "INSTANT_HEAL";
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

// 7. Content level: any level from 1 to hero level + CONTENT_LEVEL_ABOVE, slightly more often near the hero's
{
  const h = grown(1, 0); h.level = 20;
  const n = 20000; let near = 0, lo = 99, hi = 0;
  for (let i = 0; i < n; i++) { const l = contentLevel(h); lo = Math.min(lo, l); hi = Math.max(hi, l); if (Math.abs(l - 20) <= 3) near++; }
  check("content level covers low levels", lo === 1, String(lo));
  check("content level reaches above the hero", hi === 20 + CONTENT_LEVEL_ABOVE, String(hi));
  const share = near / n; // 7 of 30 levels would be 23% without the bias
  check("content level leans to the hero's level, but not much", share > 0.35 && share < 0.7, share.toFixed(2));
}

// 8. Artifact effects: data and modifiers
{
  check("every artifact has a rare and an epic effect", ARTIFACTS.every((a) => !!ARTIFACT_EFFECTS[a[4]] && !!ARTIFACT_EFFECTS[a[5]]));
  const h = grown(1, 0); h.level = 10;
  const find = (eff: string, rarity: number) => ARTIFACTS.findIndex((a) => a[rarity === 2 ? 5 : 4] === eff);
  const put = (eff: string, rarity: number): Artifact => {
    const id = find(eff, rarity); const [name, , slot, phys] = ARTIFACTS[id];
    const a: Artifact = { id, name, slot, phys, rarity, power: 10 }; h.equipment[slot] = a; return a;
  };
  const bag = bagSize(h);
  const a = put("GREAT_BAG", 2);
  check("epic artifact has its epic effect", artifactEffect(a) === "GREAT_BAG");
  check("GREAT_BAG adds 3 places", bagSize(h) === bag + 3, `${bag} → ${bagSize(h)}`);
  check("normal artifact has no effect", artifactEffect({ ...a, rarity: 0 }) === null);
  h.equipment = SLOTS.map(() => null);
  const atk = heroAttack(h);
  put(h.archetype === "MAGICAL" ? "GREAT_MAGICAL_DAMAGE" : "GREAT_PHYSICAL_DAMAGE", 2);
  check("damage effect raises attack", heroAttack(h) > atk, `${atk} → ${heroAttack(h)}`);
  h.equipment = SLOTS.map(() => null);
  const abilityEff = Object.keys(ARTIFACT_EFFECTS).find((k) => ARTIFACT_EFFECTS[k].ability && find(k, 1) >= 0 || ARTIFACT_EFFECTS[k].ability && find(k, 2) >= 0)!;
  put(abilityEff, find(abilityEff, 1) >= 0 ? 1 : 2);
  check("ability effect gives the ability in battle", !!heroBattleAbilities(h)[ARTIFACT_EFFECTS[abilityEff].ability!], abilityEff);
  h.equipment = SLOTS.map(() => null);
  put("ASTRAL_BARRIER", find("ASTRAL_BARRIER", 1) >= 0 ? 1 : 2);
  check("astral barrier lowers incoming damage", MOD.incomingDamage(h) < 1);
}

// 9. Companion traits scale with the hero's companion abilities, not coherence
{
  const h = grown(1, 0);
  const trait = Object.keys(COMPANION_ABILITIES).find((k) => COMPANION_ABILITIES[k].id === "PACK")!;
  h.companion = { idx: 0, name: "Тест", type: "животные", hp: 300, maxHp: 300, coherence: 0, abilities: [trait], dedication: 2 };
  const base = grown(1, 0);
  check("PACK adds 2 bag places", bagSize(h) === bagSize(base) + 2, `${bagSize(base)} → ${bagSize(h)}`);
  const fast = Object.keys(COMPANION_ABILITIES).find((k) => COMPANION_ABILITIES[k].id === "FLEET_FOOTED")!;
  h.companion.abilities = [fast];
  const s0 = MOD.speed(h); h.abilities.WALKER = 5; const s5 = MOD.speed(h);
  check("WALKER strengthens travel traits", Math.abs(s0 - 1.1) < 1e-9 && Math.abs(s5 - 1.2) < 1e-9, `${s0} ${s5}`);
  h.companion.hp = 0;
  check("a dead companion gives nothing", MOD.speed(h) === 1);
}

// 10. Friend / enemy preferences: quests go to their cities, harm quests take power away
{
  const h = grown(1, 0);
  const friend = PERSONS.find((p) => p.place !== h.placeId)!;
  check("set friend", useCard(h, give(h, cardId("ChangePreference")), T, `friend:${friend.id}`) === null && h.prefs.friend === friend.id);
  check("friend cannot be the enemy", useCard(h, give(h, cardId("ChangePreference")), T, `enemy:${friend.id}`) !== null);
  let toFriend = 0;
  for (let i = 0; i < 300; i++) { h.quest = null; newQuest(h, T); if (h.quest!.type === "HELP_FRIEND") { toFriend++; check("friend quest leads to the friend", h.quest!.placeId === friend.place && h.quest!.personId === friend.id); } }
  check("friend quests happen", toFriend > 10, String(toFriend));
  check("set dedication", useCard(h, give(h, cardId("ChangePreference")), T, "dedication:EGOISM") === null && h.prefs.dedication === "EGOISM");
}

// 11. Strong habits: events happen and pay out; neutral heroes have none
{
  const run = (honor: number) => {
    const h = grown(1, 0); h.level = 10; h.habits = { honor, peace: 0 };
    h.mode = "town"; h.modeTicks = 5; h.hp = h.maxHp;
    let n = 0;
    const seen = new Set(h.diary);
    for (let i = 0; i < 20000; i++) {
      step(h, T + i * 15000);
      for (const d of h.diary) if (!seen.has(d)) { seen.add(d); if (d.kind === "habit" && !/ решил/.test(d.text)) n++; }
    }
    return n;
  };
  const noble = run(800), neutral = run(0);
  check("noble hero has habit events", noble > 5, String(noble));
  check("neutral hero has none", neutral === 0, String(neutral));
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
