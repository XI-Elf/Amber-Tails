// Quest chains (questgen port): run with `npm test`. Plain assertions, no framework.
import { createQuest, generateQuest, QUEST_RECORDS, RollBack, uid, validate, type KB, type QWorld } from "../api/_lib/questgen.js";
import { newHero, newQuest, step, vote, TICK_SEC, type HeroState } from "../api/_lib/engine.js";
import { PERSONS, PLACES } from "../api/_lib/world.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}
const prof = (t: string) => (t === "BLACKSMITH" ? 1 : t === "ROGUE" ? 2 : 0);
const here = 0;
const friend = PERSONS.find((p) => p.place !== here)!.id, enemy = PERSONS.filter((p) => p.place !== here)[1].id;
const world: QWorld = {
  heroPlace: here, places: PLACES.map((p) => ({ id: p.id, holy: p.id === PLACES.length - 1 })),
  persons: PERSONS.map((p) => ({ id: p.id, place: p.place, prof: prof(p.type) })),
  prefs: { mob: 0, place: PLACES.length - 2, friend, enemy }, upgradeCost: 100, markers: [],
};
const states = (kb: KB) => Object.values(kb.states);
const finishes = (kb: KB) => states(kb).filter((s) => s.k === "finish");

// 1. every quest type builds a valid graph
for (const r of QUEST_RECORDS) {
  let ok = 0, nested = 0;
  for (let i = 0; i < 60; i++) {
    try {
      const kb = createQuest(world, r.type, Math.random);
      validate(kb);
      ok++;
      if (states(kb).filter((s) => s.k === "start").length > 1) nested++;
    } catch (e) { if (!(e instanceof RollBack)) throw e; }
  }
  // quests for a friend or an enemy lose every branch that would end the wrong way for him, so they fail more often
  check(`${r.type} builds`, ok >= (r.kind === "CHARACTER" && r.type !== "hunt" && r.type !== "hometown" ? 6 : 24), `${ok}/60`);
  if (["help", "collect_debt", "help_friend", "interfere_enemy"].includes(r.type)) check(`${r.type} has a sub-quest`, nested >= ok * 0.6, `${nested}/${ok}`);
}

// 2. restrictions: a quest to help a city never ends badly for it, a quest to harm never ends well
for (const action of ["help", "harm"] as const) {
  let n = 0, bad = 0;
  for (let i = 0; i < 40; i++) {
    const kb = generateQuest(world, ["spying", "delivery", "collect_debt", "help", "caravan"], Math.random, { kind: "place", placeId: 3, action }, 8);
    if (!kb) continue;
    n++;
    const targets = new Set([uid.place(3), ...PERSONS.filter((p) => p.place === 3).map((p) => uid.person(p.id))]);
    for (const f of finishes(kb)) for (const [who, res] of Object.entries(f.results ?? {}))
      if (targets.has(who) && res !== (action === "help" ? "successed" : "failed")) bad++;
  }
  check(`card quest to ${action} a city`, n >= 35 && bad === 0, `${n} quests, ${bad} wrong results`);
}
// friend: never a bad branch for him; enemy: never a good one
{
  let bad = 0;
  for (let i = 0; i < 40; i++) {
    const kb = generateQuest(world, ["help_friend", "interfere_enemy"], Math.random);
    for (const f of kb ? finishes(kb) : []) {
      if (f.results?.[uid.person(friend)] === "failed") bad++;
      if (f.results?.[uid.person(enemy)] === "successed") bad++;
    }
  }
  check("friend and enemy restrictions", bad === 0, String(bad));
}

// race relations: grudges never get a good ending, sympathies never a bad one; the hero's chosen friend / enemy win
{
  const others = PERSONS.filter((p) => p.id !== friend && p.id !== enemy);
  const grudges = others.filter((_, i) => i % 2 === 0).map((p) => p.id), sympathies = others.filter((_, i) => i % 2 === 1).map((p) => p.id);
  let bad = 0, n = 0;
  for (let i = 0; i < 40; i++) {
    const kb = generateQuest({ ...world, grudges: [...grudges, friend], sympathies: [...sympathies, enemy] }, ["help", "delivery", "caravan", "spying", "help_friend", "interfere_enemy"], Math.random);
    if (!kb) continue;
    n++;
    for (const f of finishes(kb)) {
      for (const id of grudges) if (f.results?.[uid.person(id)] === "successed") bad++;
      for (const id of sympathies) if (f.results?.[uid.person(id)] === "failed") bad++;
      if (f.results?.[uid.person(friend)] === "failed" || f.results?.[uid.person(enemy)] === "successed") bad++;
    }
  }
  check("race grudges and sympathies restrict quest endings", n >= 30 && bad === 0, `${n} quests, ${bad} wrong results`);
}

// a quest the player asks for (card, emissary) must not fail for a hero before the first quest (small region)
{
  let failedQuests = 0;
  const targets = [{ placeId: 0, action: "help" as const }, { placeId: 0, action: "harm" as const }, { personId: PERSONS.find((p) => p.place === 0)!.id, action: "help" as const }, { emissaryId: 1, placeId: 0, action: "help" as const }];
  // emissary quests failed ~0.6% of the time in a region of two cities: 1000 tries catch that almost surely
  for (let i = 0; i < 1000; i++) for (const target of i < 150 ? targets : targets.slice(-1)) {
    const h = newHero("Новичок", "m", Date.UTC(2026, 0, 1));
    (h as any).placeId = 0; h.town = PLACES[0].name; h.mode = "town";
    if (!newQuest(h, Date.UTC(2026, 0, 1), target)) failedQuests++;
  }
  check("asked-for quests of a new hero always start", failedQuests === 0, `${failedQuests} failed`);
}

// 3. heroes walk quest chains in the engine: quests end, power goes to the world, nothing gets stuck
const DAY = (24 * 3600) / TICK_SEC;
for (let n = 0; n < 4; n++) {
  const h: HeroState = newHero("Путник", n % 2 ? "f" : "m", 0);
  h.prefs.friend = friend; h.prefs.enemy = enemy; h.prefs.mob = null;
  let longest = 0, cur = 0, choices = 0, voted = 0;
  const types = new Set<string>();
  for (let i = 0; i < DAY; i++) {
    const q = h.quest;
    step(h, i * TICK_SEC * 1000);
    if (h.quest && h.quest === q) cur++; else { longest = Math.max(longest, cur); cur = 0; }
    if (h.quest) types.add(h.quest.type);
    if (h.quest?.choice?.alts.length) {
      choices++;
      if (voted < 3 && vote(h, h.quest.choice.alts[0].uid, i * TICK_SEC * 1000) === null) voted++;
    }
  }
  check("hero finishes quests", h.stats.quests >= 10, String(h.stats.quests));
  check("no quest runs forever", longest < DAY / 3, String(longest));
  check("quests bring power", (h.worldOutbox ?? []).some((a) => a.kind === "power"));
  check("several quest types", types.size >= 4, [...types].join(","));
  check("choices are offered and can be changed", choices > 0 && voted > 0, `${choices}/${voted}`);
  check("a changed choice is final", !h.quest?.choice || h.quest.choice.own || h.quest.choice.alts.length === 0);
  check("save stays small", JSON.stringify(h).length < 120_000, String(JSON.stringify(h).length));
}

// 4. a player's choice moves the trait by the active delta
{
  let moved = 0, tries = 0;
  for (let n = 0; n < 30 && tries < 8; n++) {
    const h = newHero("Выбор", "m", 0);
    h.habits = { honor: 0, peace: 0 };
    if (!newQuest(h, 0)) continue;
    for (let i = 0; i < 2000 && h.quest; i++) {
      if (h.quest.choice?.alts.length && h.quest.choice.own) {
        const before = { ...h.habits };
        if (vote(h, h.quest.choice.alts[0].uid, i) !== null) continue;
        tries++;
        const q = h.quest;
        for (let k = 0; k < 4000 && h.quest === q; k++) step(h, (i + k) * 15000);
        if (Math.abs(h.habits.honor - before.honor) >= 19 || Math.abs(h.habits.peace - before.peace) >= 19) moved++;
        break;
      }
      step(h, i * 15000);
    }
  }
  check("player's choice changes character", tries > 0 && moved > 0, `${moved}/${tries}`);
}

console.log(`quests: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
