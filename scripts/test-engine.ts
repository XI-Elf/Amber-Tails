// Engine checks: run with `npm test`. Plain assertions, no framework.
import { advance, CATCHUP_TICKS_PER_CALL, CARDS, combineCards, combinePlan, COMBINE_ERRORS, MAX_CARDS, newHero, newQuest, step, useCard, migrate, gearPower, TICK_SEC, normalActionPrice, pendingPick, pickArchetype, pickClass, heroClassOptions, abilityChoices, heroAttack, type HeroState, type Artifact,
  contentLevel, CONTENT_LEVEL_ABOVE, changeCardOptions, habitCardAmount, habitCardOptions, cardGoldAt, cardExpAt, cardMod, cardInvMod, STASH_MAX, HABIT_LIMIT, GIVE_COMMON_CARDS, CARD_MAX_POWER, TOP_CARD_POINTS_BONUS, RISK_LEVELS, artifactEffect, bagSize, MOD, heroBattleAbilities, habitText } from "../api/_lib/engine.js";
import { ARTIFACTS, ARTIFACT_EFFECTS, COMPANION_ABILITIES, SLOTS } from "../api/_lib/tale.js";
import { PERSONS, PLACES } from "../api/_lib/world.js";
import { cardText } from "../src/cardText.js";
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

// A one-time respec card is granted to both new and existing heroes. Returned points remain manual.
{
  const fresh = newHero("Проба", "f", T);
  const reset = cardId("ResetAbilities");
  check("new hero receives respec card", fresh.cards.includes(reset));
  const old = newHero("Былой", "m", T);
  old.cards = []; old.cardMeta = []; old.resetGiftV = 0;
  old.abilities = { HIT: 1, THICK: 2 }; old.abilityPoints = 0;
  migrate(old);
  check("existing hero receives respec once", old.cards.filter(id => id === reset).length === 1);
  migrate(old);
  check("respec not duplicated", old.cards.filter(id => id === reset).length === 1);
  const index = old.cards.indexOf(reset);
  check("respec returns manual points", useCard(old, index, T) === null && old.respecPoints === 2 && old.abilityPoints === 2 && old.choices.length > 4);
}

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
    check("LongTeleport to key point", useCard(h, give(h, cardId("LongTeleport")), T) === null && !h.quest!.task
      && (task.stop < 1 ? h.quest!.pos!.road?.[1] === task.to : h.quest!.pos!.at === task.to));
    h.quest!.task = { k: "wait", type: "chatting", left: 3, prob: 0 };
    const n0 = h.cards.length;
    check("Teleport refused while not moving", !!useCard(h, give(h, cardId("ShortTeleport")), T) && h.cards.length === n0 + 1);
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
  h.nextSpending = "INSTANT_HEAL"; // the starting spending is random and may already be EXPERIENCE
  check("ChangeItemOfExpenditure", useCard(h, give(h, cardId("ChangeItemOfExpenditure")), T, "EXPERIENCE") === null && h.nextSpending === "EXPERIENCE");
  check("ChangeItemOfExpenditure refuses the current goal", useCard(h, give(h, cardId("ChangeItemOfExpenditure")), T, "EXPERIENCE") !== null);
  check("ChangePreference", useCard(h, give(h, cardId("ChangePreference")), T, "risk:up") === null && h.prefs.risk === "HIGH");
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
  check("migrate v3", h.v === 3 && h.maxHp === 850 && h.hp === Math.round(850 * 50 / 145) && h.cardMeta!.length === h.cards.length && h.cards.length === 6 && h.prefs.religion === "INCENSE" && !h.monster);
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

// 10. Friend / enemy and companion preferences (friend quests are checked in test-quests.ts)
{
  const h = grown(1, 0);
  const friend = PERSONS.find((p) => p.place !== h.placeId)!;
  check("set friend", useCard(h, give(h, cardId("ChangePreference")), T, `friend:${friend.id}`) === null && h.prefs.friend === friend.id);
  check("friend cannot be the enemy", useCard(h, give(h, cardId("ChangePreference")), T, `enemy:${friend.id}`) !== null);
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

// 12. Archetype at level 3, class at level 13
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
  check("auto class by abilities", h.heroClass === "JESTER", String(h.heroClass));
  // the preference card changes the archetype and drops the class
  const err = useCard(h, give(h, cardId("ChangePreference")), T, "archetype:PHYSICAL");
  check("archetype card resets class", !err && h.archetype === "PHYSICAL" && !h.heroClass && pendingPick(h) === "class", String(err));
  const chosen = newHero("Выбравший", "f", 0, "HUMAN", "MAGICAL");
  chosen.level = 5;
  check("archetype chosen at creation skips level 3", chosen.archetype === "MAGICAL" && pendingPick(chosen) === null);
  check("bad archetype at creation ignored", newHero("X", "m", 0, "HUMAN", "NOPE").archetype === "");
  const low = newHero("Юный", "m", 0);
  check("archetype card refused before level 3", !!useCard(low, give(low, cardId("ChangePreference")), T, "archetype:PHYSICAL"));
}
{
  // old heroes: archetype from registration dropped below level 3, kept above; class offered from level 13
  const base = () => { const h: any = newHero("Старый", "m", 0); delete h.classV; delete h.heroClass; h.archetype = "PHYSICAL"; return h; };
  const a = base(); a.level = 2; a.archetype = "BOGUS"; migrate(a);
  const b = base(); b.level = 8; migrate(b);
  const c = base(); c.level = 20; migrate(c);
  check("migrate: unknown archetype dropped", a.archetype === "" && pendingPick(a) === null);
  check("migrate: level 8 keeps archetype", b.archetype === "PHYSICAL" && pendingPick(b) === null);
  check("migrate: level 20 is offered a class", c.archetype === "PHYSICAL" && pendingPick(c) === "class" && c.pickDue > c.stats.ticks);
}

{
  // gift cards: change race / archetype / class
  const old: any = newHero("Ветеран", "m", 0, "HUMAN", "PHYSICAL"); delete old.giftV;
  old.cards = Array(20).fill(0); old.cardMeta = Array(20).fill(null); // full hand
  migrate(old);
  const gifts = ["ChangeRace", "ChangeArchetype", "ChangeClass"].map((e) => cardId(e));
  check("gift: three new cards exist", gifts.every((i) => i >= 76 && CARDS[i].gift));
  check("gift: old hero gets all three even with a full hand", gifts.every((i) => old.cards.includes(i)) && old.cards.length === 23 && old.cardMeta.length === 23 && old.giftV === 1);
  migrate(old);
  check("gift: given only once", old.cards.length === 23);
  check("gift: new heroes get none", !newHero("Новичок", "f", 0).cards.some((i) => gifts.includes(i)));
  const h = newHero("Перевёртыш", "m", 0, "HUMAN", "PHYSICAL"); h.cards = []; h.cardMeta = [];
  check("race card refuses the same race", !!useCard(h, give(h, gifts[0]), T, "HUMAN") && h.cards.length === 1);
  check("race card changes race and religion", useCard(h, 0, T, "ORC") === null && h.race === "ORC" && h.prefs.religion === "SACRIFICE" && h.cards.length === 0);
  check("archetype card at level 1", useCard(h, give(h, gifts[1]), T, "MAGICAL") === null && h.archetype === "MAGICAL");
  check("class card refused before level 13 and kept", !!useCard(h, give(h, gifts[2]), T, "HEALER") && h.cards.length === 1);
  h.level = 13; h.abilities = { HIT: 1, REGENERATION: 2, FIREBALL: 1 }; h.heroClass = "HEALER";
  check("class card refuses the current class", !!useCard(h, 0, T, "HEALER"));
  check("class card refuses another archetype's class", !!useCard(h, 0, T, "BERSERKER"));
  check("class card changes class", useCard(h, 0, T, "BATTLEMAGE") === null && h.heroClass === "BATTLEMAGE" && h.cards.length === 0);
  check("archetype card resets class", useCard(h, give(h, gifts[1]), T, "NEUTRAL") === null && h.archetype === "NEUTRAL" && !h.heroClass && pendingPick(h) === "class");
  let drawnGift = false;
  const d = newHero("Счастливчик", "m", 0);
  for (let i = 0; i < 240 * 2 * 400 && !drawnGift; i++) { step(d, T + i * 15000); drawnGift = d.cards.some((c) => CARDS[c].gift); if (d.cards.length > 15) d.cards.length = 0, d.cardMeta!.length = 0; }
  check("gift cards are never drawn at random", !drawnGift);
}

// N. Combining cards (The Tale get_combined_cards + reactors)
{
  const hand = (...ids: number[]) => { const h = newHero("Алхимик", "m", 0); h.cards = []; h.cardMeta = []; for (const id of ids) give(h, id); return h; };
  const gold = (r: number) => cardId("AddGold", (c) => c.rarity === r);
  const err = (h: HeroState, idx: number[]) => combineCards(h, idx, T);
  // errors
  check("combine: nothing", err(hand(gold(0)), []) === COMBINE_ERRORS.NO_CARDS);
  check("combine: one common", err(hand(gold(0)), [0]) === COMBINE_ERRORS.COMBINE_1_COMMON);
  check("combine: rarity mismatch", err(hand(gold(0), gold(1)), [0, 1]) === COMBINE_ERRORS.EQUAL_RARITY_REQUIRED);
  check("combine: duplicate", err(hand(gold(1), gold(1)), [0, 0]) === COMBINE_ERRORS.DUPLICATE_IDS);
  const leg = CARDS.map((_, i) => i).filter((i) => CARDS[i].rarity === 4 && !CARDS[i].gift && CARDS[i].effect !== "GetCompanion");
  check("combine: three legendary", err(hand(leg[0], leg[1], leg[2]), [0, 1, 2]) === COMBINE_ERRORS.COMBINE_3_LEGENDARY);
  check("combine: four of a kind", err(hand(gold(0), gold(0), gold(0), gold(0)), [0, 1, 2, 3]) === COMBINE_ERRORS.TOO_MANY_CARDS);
  const gifts = CARDS.map((_, i) => i).filter((i) => CARDS[i].gift);
  check("combine: gift cards refused", err(hand(gifts[0], gifts[1], gifts[2]), [0, 1, 2]) === COMBINE_ERRORS.GIFT);
  // Simple3: 3 equal cards → the same effect one rarity up
  { const h = hand(gold(0), gold(0), gold(0)); check("combine: Simple3", err(h, [0, 1, 2]) === null && h.cards.length === 1 && h.cards[0] === gold(1)); }
  // Special: 3 short teleports → long teleport; 1 «судовая артель» → 9 emissary quests; 2 cancel quest → stop idleness
  { const h = hand(...Array(3).fill(cardId("ShortTeleport"))); check("combine: Special teleport", err(h, [0, 1, 2]) === null && h.cards.join() === String(cardId("LongTeleport"))); }
  { const h = hand(cardId("CreateClan")); check("combine: clan → 9 emissary quests", err(h, [0]) === null && h.cards.length === 9 && h.cards.every((c) => c === cardId("QuestForEmissary"))); }
  { const h = hand(...Array(9).fill(cardId("QuestForEmissary"))); check("combine: 9 emissary quests → clan", err(h, [...Array(9).keys()]) === null && h.cards.join() === String(cardId("CreateClan"))); }
  { const h = hand(cardId("CancelQuest"), cardId("CancelQuest")); check("combine: Special 2", err(h, [0, 1]) === null && h.cards.join() === String(cardId("StopIdleness"))); }
  { const h = hand(cardId("QuestForPerson")); check("combine: person → 3 place quests", err(h, [0]) === null && h.cards.length === 3 && h.cards.every((c) => c === cardId("QuestForPlace"))); }
  // fallbacks: 1 → lower rarity, 2 → same rarity other type, 3 → higher rarity
  for (let n = 0; n < 200; n++) {
    const a = hand(gold(2)); err(a, [0]);
    check("combine 1: one rarity lower", a.cards.length === 1 && CARDS[a.cards[0]].rarity === 1 && !CARDS[a.cards[0]].gift);
    const r = cardId("Regeneration"), k = cardId("InstantMonsterKill");
    const b = hand(r, k); err(b, [0, 1]);
    check("combine 2: same rarity, not the combined types", b.cards.length === 1 && CARDS[b.cards[0]].rarity === 0 && b.cards[0] !== r && b.cards[0] !== k);
    const c = hand(gold(1), cardId("LongTeleport"), cardId("FreezeCompanion")); err(c, [0, 1, 2]);
    check("combine 3: one rarity higher", c.cards.length === 1 && CARDS[c.cards[0]].rarity === 2 && !CARDS[c.cards[0]].gift);
  }
  // Same2 for companions: a new card of the same type, with a companion other than both
  { const comp = cardId("GetCompanion", (c) => c.rarity === 1);
    const h = hand(comp, comp); h.cardMeta![0] = { companionIdx: -5, name: "x" };
    check("combine: Same2 companion", err(h, [0, 1]) === null && h.cards[0] === comp && typeof h.cardMeta![0]?.companionIdx === "number" && h.cardMeta![0]!.companionIdx >= 0); }
  // the rest of the hand stays, the order of the others is kept, positions after removal are right
  { const x = cardId("Regeneration"); const h = hand(gold(0), x, gold(0), x, gold(0));
    check("combine keeps other cards", err(h, [0, 2, 4]) === null && h.cards.join() === [x, x, gold(1)].join()); }
  // a full hand: 1 → 9 cards must fit
  { const h = hand(...Array(MAX_CARDS).fill(cardId("Regeneration"))); h.cards[0] = cardId("CreateClan");
    check("combine: hand full", err(h, [0]) === COMBINE_ERRORS.HAND_FULL && h.cards.length === MAX_CARDS); }
  check("combinePlan has no side effects", (() => { const h = hand(gold(0), gold(0), gold(0)); combinePlan(h, [0, 1, 2]); return h.cards.length === 3; })());
}


// «свежий взгляд»: the player picks preference and value; every offered option is accepted
{
  const h = grown(12);
  const opts = changeCardOptions(h, "ChangePreference").options;
  check("ChangePreference offers risk one step up and down", opts.filter((o) => o[0].startsWith("risk:")).map((o) => o[0]).join() === "risk:up,risk:down");
  check("risk card: one step down", useCard(h, give(h, cardId("ChangePreference")), T, "risk:down") === null && h.prefs.risk === "LOW");
  check("risk card refuses a level name", useCard(h, give(h, cardId("ChangePreference")), T, "risk:VERY_HIGH") !== null && h.prefs.risk === "LOW");
  h.prefs.risk = "VERY_HIGH";
  check("risk card stops at the top", useCard(h, give(h, cardId("ChangePreference")), T, "risk:up") !== null && h.prefs.risk === "VERY_HIGH");
  h.prefs.risk = "NORMAL";
  for (const g of new Set(opts.map((o) => o[2]))) {
    const v = changeCardOptions(h, "ChangePreference").options.find((o) => o[2] === g)![0];
    const r = useCard(h, give(h, cardId("ChangePreference")), T, v);
    if (r !== null) check(`ChangePreference ${v}`, false, r);
  }
  // low risks no longer zero the quest money multiplier
  check("LOW/VERY_LOW keep part of quest money", RISK_LEVELS.every((r) => 1 + r[4] > 0));
}
// Worldview cards: the exact amount printed on the card, in the chosen direction, whatever the hero wears
{
  const amounts = CARDS.map((c, i) => [c, i] as const).filter(([c]) => c.effect === "ChangeHabit").sort((a, b) => a[0].rarity - b[0].rarity);
  check("habit cards grow with rarity", amounts.every(([, i], k) => k === 0 || habitCardAmount(CARDS[i].args) > habitCardAmount(CARDS[amounts[k - 1][1]].args)));
  for (const [c, i] of amounts) {
    const n = habitCardAmount(c.args);
    for (const [key, dir] of [["honor", 1], ["honor", -1], ["peace", 1], ["peace", -1]] as const) {
      const h = grown(12); h.habits = { honor: 0, peace: 0 };
      h.habits.honor = 0; h.habits.peace = 0;
      const want = Math.max(-HABIT_LIMIT, Math.min(HABIT_LIMIT, dir * n));
      const err = useCard(h, give(h, i), T, `${key}:${dir}`);
      check(`habit card «${c.title}» ${key} ${dir > 0 ? "+" : "-"}${n}`, err === null && h.habits[key] === want, `${h.habits[key]} != ${want}`);
    }
  }
  const h = grown(12); h.habits = { honor: 500, peace: 0 };
  const one = amounts[0][1];
  check("habit card: ability multipliers do not change the amount", (h.abilities.IDEOLOGICAL = 3, useCard(h, give(h, one), T, "honor:1") === null && h.habits.honor === 510));
  h.habits.honor = HABIT_LIMIT;
  check("habit card refuses at the limit", useCard(h, give(h, one), T, "honor:1") !== null && h.habits.honor === HABIT_LIMIT);
  h.habits.honor = 1800;
  check("a trait beyond 1000 is still the extreme interval", MOD.cloudedMind(h) || typeof habitText(h, "honor") === "string" && habitText(h, "honor") === habitText({ ...h, habits: { honor: 1000, peace: 0 } } as HeroState, "honor"));
  check("habit card options list exact amounts", habitCardOptions(grown(12), one).map((o) => o[0]).join() === "honor:1,honor:-1,peace:1,peace:-1");
}
// Rewards grow with rarity inside every family of cards, and every card has its own description
{
  const rank = (c: typeof CARDS[number]) => c.effect === "AddGold" ? goldOf(c) : c.effect === "AddExperience" ? cardExpAt(20, c.args) : c.effect === "GiveCommonCards" ? GIVE_COMMON_CARDS[c.rarity] : cardMod(c.args, 1);
  const goldOf = (c: typeof CARDS[number]) => cardGoldAt(20, c.args);
  for (const eff of ["AddGold", "AddExperience", "KeepersGoods", "HealCompanion", "ChangeHabit", "AddCompanionExpirence", "GiveCommonCards", "GiveStability"]) {
    const fam = CARDS.filter((c) => c.effect === eff).sort((a, b) => a.rarity - b.rarity);
    check(`${eff}: reward grows with rarity`, fam.every((c, k) => k === 0 || rank(c) > rank(fam[k - 1])), fam.map(rank).join());
  }
  for (const eff of ["AddPoliticPower", "AddClansPoints"]) {
    const fam = CARDS.filter((c) => c.effect === eff).sort((a, b) => a.rarity - b.rarity);
    const v = (c: typeof CARDS[number]) => cardInvMod(c.args, eff === "AddClansPoints" ? TOP_CARD_POINTS_BONUS : CARD_MAX_POWER);
    check(`${eff}: reward grows with rarity`, fam.every((c, k) => k === 0 || v(c) > v(fam[k - 1])));
  }
  CARDS.forEach((c, i) => {
    const t = cardText(i, 12).text;
    check(`card «${c.title}» has a description of its own`, !!t && !/пока не работает|общего мира|политикой/.test(t), t);
    if (c.effect === "ChangeHabit") check(`card «${c.title}» shows its amount`, t.includes(String(habitCardAmount(c.args))), t);
  });
  // the companion card text names the rarity the engine really gives (UNCOMMON once matched "COMMON" and read "обычного")
  CARDS.forEach((c, i) => { if (c.effect === "GetCompanion") check(`card «${c.title}» names its rarity`, cardText(i).text.startsWith(`Герой получает ${["обычного", "необычного", "редкого", "эпического", "легендарного"][c.rarity]} спутника`), cardText(i).text); });
  check("risk card text says one step", cardText(CARDS.findIndex((c) => c.effect === "ChangePreference")).text.includes("ровно на одну ступень"));
}
// 56 cards in hand, the overflow waits in the stash (30) and walks back into the hand
{
  const h = grown(12); h.cards = []; h.cardMeta = []; h.cardStash = [];
  const reg = cardId("Regeneration");
  for (let i = 0; i < MAX_CARDS; i++) give(h, reg);
  check("hand holds 56", h.cards.length === 56 && MAX_CARDS === 56);
  const big = cardId("GiveCommonCards", (c) => c.rarity === 4);
  check("legendary common-cards card gives 30", GIVE_COMMON_CARDS[4] === 30);
  h.cards[0] = big;
  check("play it with a full hand", useCard(h, 0, T) === null);
  check("overflow goes to the stash", h.cards.length === MAX_CARDS && h.cardStash!.length === 29, `${h.cards.length}/${h.cardStash?.length}`);
  give(h, big); h.cards.pop(); h.cardMeta!.pop(); h.cards[2] = big; useCard(h, 2, T);
  check("stash is capped at 30", h.cardStash!.length === STASH_MAX, String(h.cardStash!.length));
  const before = h.cardStash!.length;
  h.hp = 1; h.cards[1] = reg; useCard(h, 1, T);
  check("a freed place is filled from the stash", h.cards.length === MAX_CARDS && h.cardStash!.length === before - 1 && h.cardMeta!.length === h.cards.length);
}
// teleports: short = a third of the leg, long = the end of the leg
{
  const mk = () => { const h = grown(12); h.mode = "travel"; h.quest = { type: "x", title: "x", length: 10, progress: 0, reward: 0, task: { k: "move", from: 0, to: 1, length: 30, progress: 0, stop: 1, speed: 1, danger: 1 } } as any; return h; };
  const a = mk(); useCard(a, give(a, cardId("ShortTeleport")), T);
  check("short teleport: a third of the leg", (a.quest!.task as any)?.progress === 10, JSON.stringify(a.quest!.task));
  const b = mk(); useCard(b, give(b, cardId("LongTeleport")), T);
  check("long teleport: to the end of the leg", !b.quest!.task && b.quest!.pos?.at === 1, JSON.stringify(b.quest!.pos));
}
// offline progress: no limit on the absence; a long one is lived in parts and summed up once
{
  const DAY = 86400e3, TICKS_PER_DAY = 86400 / TICK_SEC;
  const awayLog = (h: HeroState) => (h.chronicle ?? []).filter((e) => e.kind === "away");
  const a = newHero("Долгий", "m", 0);
  const r = advance(a, 0, 10 * DAY, { maxTicks: 20 * TICKS_PER_DAY });
  check("10 days away are lived in full", a.stats.ticks === 10 * TICKS_PER_DAY && r === 10 * DAY, `${a.stats.ticks}`);
  check("one summary for the absence", awayLog(a).length === 1 && awayLog(a)[0].from === 0 && /10 сут/.test(awayLog(a)[0].text), JSON.stringify(awayLog(a)));
  check("no «3 days» cap text", !/больше 3 суток/.test(awayLog(a)[0]?.text ?? ""));

  const b = newHero("Частями", "f", 0);
  const now = 10 * DAY + 7000; // not a whole number of ticks: the remainder waits for the next tick
  let t = 0, calls = 0;
  while (calls < 20) { const nt = advance(b, t, now, { maxTicks: 3 * TICKS_PER_DAY }); calls++; if (nt === t) break; t = nt;
    if (t < 10 * DAY) check("pending summary while behind", !!b.awayPending && b.awayPending.from === 0 && awayLog(b).length === 0); }
  check("parts: all ticks lived", b.stats.ticks === 10 * TICKS_PER_DAY && t === 10 * DAY, `${b.stats.ticks} ${t}`);
  check("parts: 3+3+3+1 days, then nothing left", calls === 5, String(calls));
  check("parts: one summary covering the whole absence", awayLog(b).length === 1 && awayLog(b)[0].from === 0 && /10 сут/.test(awayLog(b)[0].text) && !b.awayPending, JSON.stringify(awayLog(b)));
  check("parts: summary counts all wins", (awayLog(b)[0]?.text ?? "").includes(`побед: ${b.stats.kills.toLocaleString("ru-RU")}`), awayLog(b)[0]?.text);
  check("parts: the pending state survives migrate", (() => { const c = newHero("М", "m", 0); advance(c, 0, 5 * DAY, { maxTicks: TICKS_PER_DAY }); return !!migrate(JSON.parse(JSON.stringify(c))).awayPending; })());

  const d = newHero("Спешащий", "m", 0);
  const nd = advance(d, 0, 400 * DAY, { deadline: 0 }); // the deadline has passed: stop after the first block of ticks, but move on
  check("deadline stops early but progresses", nd > 0 && nd < 400 * DAY && d.stats.ticks === 1024, `${d.stats.ticks}`);
  const e = newHero("Обычный", "f", 0);
  advance(e, 0, 400 * DAY);
  check("default part is 30 days", e.stats.ticks === CATCHUP_TICKS_PER_CALL && CATCHUP_TICKS_PER_CALL === 30 * TICKS_PER_DAY);
  const f = newHero("Короткий", "m", 0);
  check("short absence: no summary", advance(f, 0, 5 * 60e3) === 5 * 60e3 && awayLog(f).length === 0 && !f.awayPending);
}
console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
