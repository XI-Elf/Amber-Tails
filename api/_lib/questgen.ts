// Quest chains: a TypeScript port of questgen (github.com/the-tale/questgen, BSD-3-Clause, Copyright (c) 2013 Yaletski Aliaksei).
// A quest is a graph of states and jumps in a knowledge base (facts.py). Templates (quests/*.py) build the graph,
// transformators (transformators.py) pick random events, cut branches forbidden by restrictions, drop broken states
// and pick default choices by the hero's character; the machine (machine.py) walks the graph and asks an interpreter
// (engine.ts, after The Tale game/quests/prototypes.py) to check and satisfy requirements and to do actions.
// Nested quests: «help», «collect debt», «help a friend», «interfere with an enemy» and «search for a smith» embed a
// sub-quest of an actor; its finish leads back into the parent graph. The knowledge base is plain JSON and lives in the
// hero's save. See docs/THE_TALE_PORT.md.

export const MARKERS = { HONORABLE: 0, DISHONORABLE: 1, AGGRESSIVE: 2, UNAGGRESSIVE: 3 } as const;
export const MARKER_GROUPS: number[][] = [[0, 1], [2, 3]];
export const PROFESSION = { NONE: 0, BLACKSMITH: 1, ROGUE: 2 } as const;
export const SOCIAL = { PARTNER: 0, CONCURRENT: 1 } as const;
export type Result = "successed" | "neutral" | "failed";
export const ROLES = {
  INITIATOR: "initiator", INITIATOR_POSITION: "initiator_position", RECEIVER: "receiver", RECEIVER_POSITION: "receiver_position",
  ANTAGONIST: "antagonist", ANTAGONIST_POSITION: "antagonist_position",
} as const;

// ---------- facts ----------
/** requirements.py: LocatedIn / LocatedNear / LocatedOnRoad / HasMoney / IsAlive */
export type Req =
  | { k: "in"; o: string; p: string }
  | { k: "near"; o: string; p: string }
  | { k: "road"; o: string; from: string; to: string; pct: number }
  | { k: "money"; o: string; money: number }
  | { k: "alive"; o: string };
/** actions.py: Message / GiveReward / Fight / DoNothing / UpgradeEquipment / MoveNear */
export type Act =
  | { k: "msg"; t: string }
  | { k: "reward"; t: string; scale: number }
  | { k: "fight"; merc?: boolean; mob?: string }
  | { k: "wait"; t: string }
  | { k: "upgrade"; cost: number | null }
  | { k: "near"; o: string; p?: string };
export type StateKind = "start" | "finish" | "fake" | "choice" | "question" | "state";
export interface QState {
  uid: string; k: StateKind; req: Req[]; acts: Act[];
  /** start: quest type; start/finish: nesting (0 is the outer quest) */
  type?: string; nesting?: number;
  /** finish: results for actors and the start it closes */
  results?: Record<string, Result>; start?: string;
  /** question: the condition */
  cond?: Req[];
}
export interface QJump {
  uid: string; k: "jump" | "option" | "answer"; from: string; to: string; sa: Act[]; ea: Act[];
  /** option: type (for texts) and markers; answer: the condition value */
  type?: string; markers?: number[]; cond?: boolean;
}
export interface QActor { uid: string; k: "hero" | "place" | "person" | "mob"; id: number; emissary?: boolean; prof?: number; holy?: boolean }
export interface QParticipant { start: string; who: string; role: string }
export interface KB {
  actors: Record<string, QActor>;
  states: Record<string, QState>;
  jumps: Record<string, QJump>;
  links: string[][];
  /** ChoicePath: choice uid → option uid and whether it is still the hero's own (default) choice */
  paths: Record<string, { o: string; d: boolean }>;
  parts: QParticipant[];
  /** ProfessionMarker: persons whose power from the quest is divided by the number of professions */
  prof: string[];
  ptr: { s: string | null; j: string | null };
}

// ---------- the world the quest is built from (game/quests/logic.py get_knowledge_base) ----------
export interface QWorld {
  heroPlace: number;
  /** places of the quest region */
  places: { id: number; holy: boolean }[];
  /** weight: how readily the Master offers a quest to this hero (attitude of the Master's people, city_policy.ts) */
  persons: { id: number; place: number; prof: number; weight?: number }[];
  emissaries?: { id: number; place: number }[];
  /** social connections between persons: [from, to, type] */
  social?: [number, number, number][];
  prefs: { mob?: number; place?: number; friend?: number; enemy?: number };
  /** Masters the hero's people is in open conflict with (this quest): quests don't end well for them */
  grudges?: number[];
  /** Masters the hero's people regard warmly (this quest): quests don't end badly for them */
  sympathies?: number[];
  /** persons the hero harmed recently: they don't give the first quest in the hero's city */
  notFirst?: number[];
  upgradeCost: number;
  /** preferred option markers (the hero's character) */
  markers: number[];
}
export type Restriction = "onlyGood" | "onlyBad" | "exceptGood" | "exceptBad";
interface Gen extends KB {
  events: string[][];
  located: Record<string, string>;
  restr: { k: Restriction; o: string }[];
  notFirst: Set<string>;
  social: { from: string; to: string; type: number }[];
  prefs: { mob?: string; place?: string; friend?: string; enemy?: string };
  upgradeCost: number;
  /** person uid -> weight of being picked (absent = 1); not saved with the quest */
  weights?: Record<string, number>;
}

export const uid = {
  hero: "hero",
  place: (id: number) => `pl${id}`,
  person: (id: number) => `ps${id}`,
  emissary: (id: number) => `em${id}`,
  mob: (id: number) => `mob${id}`,
};
export class RollBack extends Error {}

type Rnd = () => number;
const choice = <T>(rnd: Rnd, a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const uniform = (rnd: Rnd, a: number, b: number) => a + (b - a) * rnd();
/** one random number, like choice(); equal weights pick exactly what choice() picks */
function weightedChoice<T>(rnd: Rnd, a: readonly T[], weight: (x: T) => number): T {
  const ws = a.map((x) => Math.max(0, weight(x)));
  const total = ws.reduce((s, v) => s + v, 0);
  if (!(total > 0) || ws.every((v) => v === ws[0])) return choice(rnd, a);
  let r = rnd() * total;
  for (let i = 0; i < a.length; i++) { r -= ws[i]; if (r < 0) return a[i]; }
  return a[a.length - 1];
}
function sample<T>(rnd: Rnd, a: readonly T[], n: number): T[] {
  const rest = [...a], out: T[] = [];
  while (out.length < n && rest.length) out.push(rest.splice(Math.floor(rnd() * rest.length), 1)[0]);
  return out;
}

// ---------- selector.py ----------
interface Opts { allowed?: string[]; excluded?: string[]; tags?: string[] }
interface Built { start: string; finishes: string[] }
interface PersonQuery {
  firstInitiator?: boolean; candidates?: string[]; professions?: number[]; places?: string[];
  restrictPlaces?: boolean; restrictPersons?: boolean; restrictSocial?: [string, number][]; social?: [string, number][];
}
export class Selector {
  reserved = new Set<string>();
  private excludedQuests = new Set<string>();
  private ns = 0;
  constructor(public kb: Gen, public rnd: Rnd, private socialProbability = 0) {}
  nextNs() { return `q${this.ns++}_`; }
  reserve(u: string) { this.reserved.add(u); }
  newPlace(o: { candidates?: string[]; holy?: boolean } = {}): string {
    let places = Object.values(this.kb.actors).filter((a) => a.k === "place" && !this.reserved.has(a.uid));
    if (o.holy) places = places.filter((p) => p.holy);
    if (o.candidates) places = places.filter((p) => o.candidates!.includes(p.uid));
    if (!places.length) throw new RollBack("new_place");
    const p = choice(this.rnd, places);
    this.reserved.add(p.uid);
    return p.uid;
  }
  placeFor(object: string): string {
    const place = this.kb.located[object];
    if (!place) throw new RollBack("place_for");
    this.reserved.add(place);
    return place;
  }
  private connected(person: string, other: string, type: number) {
    return this.kb.social.some((s) => s.from === person && s.to === other && s.type === type);
  }
  newPerson(q: PersonQuery = {}): string {
    const { restrictPlaces = true, restrictPersons = true } = q;
    let persons = Object.entries(this.kb.located)
      .filter(([o, p]) => this.kb.actors[o]?.k === "person"
        && !(restrictPlaces && this.reserved.has(p)) && !(restrictPersons && this.reserved.has(o))
        && (!q.places || q.places.includes(p)))
      .map(([o]) => o);
    for (const [other, type] of q.restrictSocial ?? []) persons = persons.filter((p) => !this.connected(p, other, type));
    let socialApplied = false;
    if (q.social?.length && this.rnd() < this.socialProbability * new Set(q.social.map((s) => s[0])).size) {
      socialApplied = true;
      persons = persons.filter((p) => q.social!.some(([other, type]) => this.connected(p, other, type)));
    }
    if (q.professions) persons = persons.filter((p) => q.professions!.includes(this.kb.actors[p].prof ?? 0));
    if (q.candidates) persons = persons.filter((p) => q.candidates!.includes(p));
    if (q.firstInitiator) persons = persons.filter((p) => !this.kb.notFirst.has(p));
    if (!persons.length) {
      if (socialApplied) return this.newPerson({ ...q, social: [] });
      throw new RollBack("new_person");
    }
    const p = weightedChoice(this.rnd, persons, (o) => this.kb.weights?.[o] ?? 1);
    this.reserved.add(p);
    return p;
  }
  private available(method: "fromPlace" | "fromPerson" | "between2", o: Opts) {
    const excluded = new Set([...(o.excluded ?? []), ...this.excludedQuests]);
    const list = Object.entries(QUESTS).filter(([type, q]) => !excluded.has(type) && (!o.allowed || o.allowed.includes(type))
      && (o.tags ?? []).every((t) => q.tags.includes(t)) && q[method]);
    if (!list.length) throw new RollBack("no quest choices");
    const [type, q] = choice(this.rnd, list);
    if (q.tags.includes("has_subquests")) this.excludedQuests.add(type);
    return q;
  }
  createFromPlace(nesting: number, place: string, o: Opts): Built { return this.available("fromPlace", o).fromPlace(this, nesting, place); }
  createFromPerson(nesting: number, initiator: string, o: Opts): Built { return this.available("fromPerson", o).fromPerson(this, nesting, initiator); }
  createBetween2(nesting: number, initiator: string, receiver: string, o: Opts): Built {
    return this.available("between2", o).between2(this, nesting, initiator, receiver);
  }
}

// ---------- template helpers ----------
function builder(sel: Selector) {
  const kb = sel.kb, ns = sel.nextNs();
  const state = (name: string, k: StateKind, o: Partial<QState> = {}) => {
    const s: QState = { uid: ns + name, k, req: [], acts: [], ...o };
    kb.states[s.uid] = s;
    return s.uid;
  };
  const addJump = (j: QJump) => { kb.jumps[j.uid] = j; return j.uid; };
  return {
    ns, state,
    jump: (from: string, to: string, sa: Act[] = [], ea: Act[] = []) => addJump({ uid: `#jump(${from},${to})`, k: "jump", from, to, sa, ea }),
    option: (from: string, to: string, type: string, markers: number[], sa: Act[] = []) =>
      addJump({ uid: `#option(${from},${to},${type})`, k: "option", from, to, sa, ea: [], type, markers }),
    answer: (from: string, to: string, cond: boolean, sa: Act[] = []) => addJump({ uid: `#answer(${from},${to},${cond})`, k: "answer", from, to, sa, ea: [], cond }),
    link: (...options: string[]) => { kb.links.push(options); },
    event: (...members: string[]) => { kb.events.push(members); },
    part: (start: string, who: string, role: string) => { kb.parts.push({ start, who, role }); },
    prof: (person: string) => { if (!kb.prof.includes(person)) kb.prof.push(person); },
    start: (type: string, nesting: number, req: Req[]) => state("start", "start", { type, nesting, req, acts: [msg("intro")] }),
    finish: (name: string, start: string, nesting: number, results: Record<string, Result>, req: Req[], acts: Act[], k: StateKind = "finish") =>
      state(name, k, { start, nesting, results, req, acts }),
  };
}
const msg = (t: string): Act => ({ k: "msg", t });
const reward = (t: string, scale = 1): Act => ({ k: "reward", t, scale });
const fight = (merc = false, mob?: string): Act => (mob ? { k: "fight", mob } : { k: "fight", merc });
const H = uid.hero;
const inPlace = (o: string, p: string): Req => ({ k: "in", o, p });
const alive: Req = { k: "alive", o: H };
const S = "successed", N = "neutral", F = "failed";
const { HONORABLE, DISHONORABLE, AGGRESSIVE, UNAGGRESSIVE } = MARKERS;

interface QuestDef {
  tags: string[];
  fromPlace: (sel: Selector, nesting: number, place: string) => Built;
  fromPerson: (sel: Selector, nesting: number, initiator: string) => Built;
  between2: (sel: Selector, nesting: number, initiator: string, receiver: string) => Built;
}
type Construct = (sel: Selector, nesting: number, initiator: string | null, initPos: string, receiver: string | null, recvPos: string) => Built;
/** base_quest.py QuestBetween2 */
function between2Quest(tags: string[], findReceiver: (sel: Selector, initiator: string | null) => string | null, construct: Construct,
  fromPlace?: (sel: Selector, nesting: number, place: string) => Built): QuestDef {
  const between2 = (sel: Selector, nesting: number, initiator: string, receiver: string) =>
    construct(sel, nesting, initiator, sel.placeFor(initiator), receiver, receiver ? sel.placeFor(receiver) : (() => { throw new RollBack("receiver"); })());
  return {
    tags,
    fromPlace: fromPlace ?? ((sel, nesting, place) => {
      const initiator = sel.newPerson({ firstInitiator: nesting === 0, restrictPlaces: false, places: [place] });
      const receiver = findReceiver(sel, initiator);
      if (!receiver) throw new RollBack("receiver");
      return between2(sel, nesting, initiator, receiver);
    }),
    fromPerson: (sel, nesting, initiator) => {
      const receiver = findReceiver(sel, initiator);
      if (!receiver) throw new RollBack("receiver");
      return between2(sel, nesting, initiator, receiver);
    },
    between2,
  };
}
/** a sub-quest of `initiator` (logic.filter_subquest): its own start and finishes, wired into the parent by `wire` */
function subquest(sub: Built, sel: Selector, wireStart: (start: string) => void, wireFinish: (finish: QState) => void) {
  wireStart(sub.start);
  for (const f of sub.finishes) wireFinish(sel.kb.states[f]);
}
const partner = (i: string | null): [string, number][] => (i ? [[i, SOCIAL.PARTNER]] : []);
const concurrent = (i: string | null): [string, number][] => (i ? [[i, SOCIAL.CONCURRENT]] : []);

// ---------- quests/*.py ----------
const spying = between2Quest(["can_start", "can_continue"],
  (sel, i) => sel.newPerson({ restrictSocial: partner(i), social: concurrent(i) }),
  (sel, nesting, initiator, initPos, receiver, recvPos) => {
    const b = builder(sel);
    const start = b.start("spying", nesting, [inPlace(H, initPos), inPlace(receiver!, recvPos)]);
    b.part(start, initiator!, ROLES.INITIATOR); b.part(start, receiver!, ROLES.RECEIVER);
    const startSpying = b.state("start_spying", "choice", { req: [inPlace(H, recvPos)], acts: [msg("arrived_to_target")] });
    const middle = b.state("spying_middle", "choice", { acts: [{ k: "near", o: H, p: recvPos }] });
    const cont = b.state("continue_spying", "state");
    const success = b.state("success_spying", "state", { req: [{ k: "near", o: H, p: recvPos }], acts: [msg("success_spying"), { k: "near", o: H, p: recvPos }] });
    const witness = b.state("witness", "state", { req: [{ k: "near", o: H, p: recvPos }], acts: [msg("witness"), { k: "near", o: H, p: recvPos }] });
    const witnessFight = b.state("witness_fight", "question", { cond: [alive], acts: [msg("witness_fight"), fight(true)] });
    const openUp = b.state("open_up", "state", { req: [inPlace(H, recvPos)], acts: [msg("open_up")] });
    const report = b.finish("report_data", start, nesting, { [initiator!]: S, [receiver!]: F }, [inPlace(H, initPos)], [reward("report_data")]);
    const finishChoice = b.state("finish_spying_choice", "choice");
    const blackmail = b.finish("blackmail_finish", start, nesting, { [initiator!]: N, [receiver!]: F }, [inPlace(H, recvPos)], [reward("blackmail_finish", 1.25)]);
    const witnessFailed = b.finish("witness_failed", start, nesting, { [initiator!]: N, [receiver!]: N }, [], [msg("witness_failed")]);
    const openUpFinish = b.finish("open_up_finish", start, nesting, { [initiator!]: F, [receiver!]: S }, [inPlace(H, recvPos)], [reward("open_up_finish")]);
    const openUpLying = b.finish("open_up_lying", start, nesting, { [initiator!]: F, [receiver!]: S }, [inPlace(H, initPos)], [reward("open_up_lying", 1.5)]);
    b.jump(start, startSpying);
    const o1 = b.option(startSpying, middle, "spy", [HONORABLE], [msg("start_spying")]);
    const o1b = b.option(startSpying, middle, "blackmail", [DISHONORABLE], [msg("start_spying")]);
    b.option(startSpying, openUp, "open_up", [DISHONORABLE], [msg("start_open_up")]);
    const o2 = b.option(middle, cont, "spy", [HONORABLE]);
    const o2b = b.option(middle, cont, "blackmail", [DISHONORABLE]);
    b.option(middle, openUp, "open_up", [DISHONORABLE], [msg("start_open_up")]);
    const o3 = b.option(finishChoice, report, "spy", [HONORABLE], [msg("go_report_data")]);
    const o3b = b.option(finishChoice, blackmail, "blackmail", [DISHONORABLE], [msg("go_blackmail")]);
    b.jump(cont, success); b.jump(cont, witness);
    b.jump(success, finishChoice);
    b.jump(witness, witnessFight);
    b.jump(openUp, openUpFinish); b.jump(openUp, openUpLying, [msg("move_to_report_lie")]);
    b.link(o1, o2, o3); b.link(o1b, o2b, o3b);
    b.answer(witnessFight, finishChoice, true); b.answer(witnessFight, witnessFailed, false);
    b.event(openUpFinish, openUpLying); b.event(success, witness);
    return { start, finishes: [report, blackmail, witnessFailed, openUpFinish, openUpLying] };
  });

const caravan = between2Quest(["can_start", "can_continue"],
  (sel, i) => sel.newPerson({ restrictSocial: concurrent(i), social: partner(i) }),
  (sel, nesting, initiator, initPos, receiver, recvPos) => {
    const b = builder(sel);
    const market = sel.newPlace();
    const start = b.start("caravan", nesting, [inPlace(H, initPos)]);
    b.part(start, initiator!, ROLES.INITIATOR); b.part(start, receiver!, ROLES.RECEIVER); b.part(start, market, ROLES.ANTAGONIST_POSITION);
    const p1 = uniform(sel.rnd, 0.1, 0.3), p2 = uniform(sel.rnd, 0.4, 0.6), p3 = uniform(sel.rnd, 0.7, 0.9);
    const road = (pct: number): Req => ({ k: "road", o: H, from: initPos, to: recvPos, pct });
    const firstMoving = b.state("first_moving", "state", { req: [road(p1)] });
    const caravanChoice = b.state("caravan_choice", "choice");
    const firstDefence = b.state("first_defence", "choice", { req: [road(p2)], acts: [msg("defence")] });
    const firstDefenceContinue = b.state("first_defence_continue", "question", { cond: [alive], acts: [fight()] });
    const secondMoving = b.state("second_moving", "state", { req: [road(p3)] });
    const secondDefence = b.state("second_defence", "question", { cond: [alive], acts: [msg("defence"), fight()] });
    const all = (r: Result, m: Result) => ({ [initiator!]: r, [receiver!]: r, [market]: m });
    const finishDefence = b.finish("finish_defence", start, nesting, all(S, N), [inPlace(H, recvPos)], [reward("finish_defence")]);
    const moveToAttack = b.state("move_to_attack", "state", { req: [road(p2)] });
    const attack = b.state("attack", "question", { cond: [alive], acts: [msg("attack"), fight(true)] });
    const run = b.state("run", "state", { acts: [{ k: "near", o: H }] });
    const fightState = b.state("fight", "question", { cond: [alive], acts: [msg("fight"), fight(true)] });
    const hide = b.state("hide", "state", { acts: [msg("hide"), { k: "near", o: H }] });
    const finishAttack = b.finish("finish_attack", start, nesting, all(F, S), [inPlace(H, market)], [reward("finish_attack", 1.5)]);
    const defenceFailed = b.finish("finish_defence_failed", start, nesting, all(N, N), [], [msg("finish_defence_failed")]);
    const attackFailed = b.finish("finish_attack_failed", start, nesting, all(N, N), [], [msg("finish_attack_failed")]);
    b.jump(start, firstMoving, [msg("first_moving")]);
    b.jump(firstMoving, caravanChoice);
    const c1 = b.option(caravanChoice, firstDefence, "jump_defence", [HONORABLE], [msg("choose_defence")]);
    b.option(caravanChoice, moveToAttack, "jump_attack", [DISHONORABLE], [msg("choose_attack")]);
    const c2 = b.option(firstDefence, firstDefenceContinue, "jump_defence", [HONORABLE]);
    b.option(firstDefence, moveToAttack, "jump_attack", [DISHONORABLE], [msg("choose_attack")]);
    b.answer(firstDefenceContinue, secondMoving, true); b.answer(firstDefenceContinue, defenceFailed, false);
    b.jump(secondMoving, secondDefence);
    b.answer(secondDefence, finishDefence, true); b.answer(secondDefence, defenceFailed, false);
    b.jump(moveToAttack, attack);
    b.answer(attack, run, true, [msg("start_run")]); b.answer(attack, attackFailed, false);
    b.jump(run, fightState);
    b.answer(fightState, hide, true, [msg("start_hide")]); b.answer(fightState, attackFailed, false);
    b.jump(hide, finishAttack);
    b.link(c1, c2);
    return { start, finishes: [finishDefence, finishAttack, defenceFailed, attackFailed] };
  });

const delivery = between2Quest(["can_start", "can_continue"],
  (sel, i) => sel.newPerson({ restrictSocial: concurrent(i), social: partner(i) }),
  (sel, nesting, initiator, initPos, receiver, recvPos) => {
    const b = builder(sel);
    const q = { restrictSocial: [...partner(initiator), ...partner(receiver)], social: [...concurrent(initiator), ...concurrent(receiver)] };
    let antagonist: string, rogue = true;
    try { antagonist = sel.newPerson({ ...q, professions: [PROFESSION.ROGUE] }); }
    catch (e) { if (!(e instanceof RollBack)) throw e; antagonist = sel.newPerson(q); rogue = false; }
    const antPos = sel.placeFor(antagonist);
    const start = b.start("delivery", nesting, [inPlace(H, initPos)]);
    b.part(start, initiator!, ROLES.INITIATOR); b.part(start, receiver!, ROLES.RECEIVER); b.part(start, antagonist, ROLES.ANTAGONIST);
    const res = (i: Result, a: Result) => ({ [initiator!]: i, [receiver!]: i, [antagonist]: a });
    const deliveryChoice = b.state("delivery_choice", "choice");
    const finishDelivery = b.finish("finish_delivery", start, nesting, res(S, N), [inPlace(H, recvPos)], [reward("finish_delivery")]);
    const finishFake = b.finish("finish_fake_delivery", start, nesting, res(F, N), [inPlace(H, recvPos)], [reward("finish_fake_delivery", 2)]);
    const dummy = b.finish("dummy_state", start, nesting, res(N, N), [], [], "fake");
    const finishSteal = b.finish("finish_steal", start, nesting, res(F, S), [inPlace(H, antPos)], [reward("finish_steal", 1.5)]);
    const stolen = b.state("delivery_stealed", "state", {
      req: [{ k: "road", o: H, from: initPos, to: recvPos, pct: uniform(sel.rnd, 0.6, 0.9) }], acts: [msg("delivery_stealed"), { k: "near", o: H }],
    });
    const fightThief = b.state("fight_for_stealed", "question", { cond: [alive], acts: [msg("fight_thief"), fight(true)] });
    const died = b.finish("finish_fight_for_stealed__hero_died", start, nesting, res(N, N), [], [msg("finish_fight_for_stealed__hero_died")]);
    const returned = b.finish("finish_fight_for_stealed__delivery", start, nesting, res(S, N), [inPlace(H, recvPos)], [reward("finish_delivery")]);
    b.jump(start, deliveryChoice);
    b.jump(stolen, fightThief);
    b.option(deliveryChoice, stolen, "delivery", [HONORABLE], [msg("start_delivery")]);
    b.option(deliveryChoice, finishDelivery, "delivery", [HONORABLE], [msg("start_delivery")]);
    b.option(deliveryChoice, finishSteal, "steal", [DISHONORABLE], [msg("start_steal")]);
    b.option(deliveryChoice, finishFake, "fake", [DISHONORABLE], [msg("start_fake")]);
    b.option(deliveryChoice, dummy, "dummy_lie", []);
    b.answer(fightThief, returned, true, [msg("delivery_returned")]); b.answer(fightThief, died, false);
    b.event(stolen, finishDelivery); b.event(dummy, finishFake);
    if (rogue) b.prof(antagonist);
    return { start, finishes: [finishDelivery, finishFake, finishSteal, died, returned] };
  });

const collectDebt = between2Quest(["can_start", "has_subquests"],
  (sel, i) => sel.newPerson({ restrictSocial: partner(i), social: concurrent(i) }),
  (sel, nesting, initiator, initPos, receiver, recvPos) => {
    const b = builder(sel);
    const start = b.start("collect_debt", nesting, [inPlace(H, initPos), inPlace(receiver!, recvPos)]);
    b.part(start, initiator!, ROLES.INITIATOR); b.part(start, receiver!, ROLES.RECEIVER);
    const chooseMethod = b.state("choose_method", "choice", { req: [inPlace(H, recvPos)], acts: [msg("move_to_receiver")] });
    const attack = b.state("attack", "question", { req: [inPlace(H, recvPos)], acts: [msg("attack"), fight(true)], cond: [alive] });
    const attackOk = b.finish("finish_attack_successed", start, nesting, { [initiator!]: S, [receiver!]: F }, [inPlace(H, initPos)], [reward("finish_attack_successed")]);
    const attackFailed = b.finish("finish_attack_failed", start, nesting, { [initiator!]: N, [receiver!]: N }, [], [msg("finish_attack_failed")]);
    const help = b.state("help", "state", { req: [inPlace(H, recvPos)] });
    const finishHelp = b.finish("finish_help", start, nesting, { [initiator!]: S, [receiver!]: S }, [inPlace(H, initPos)], [reward("finish_help")]);
    const sub = sel.createFromPerson(nesting + 1, receiver!, { tags: ["can_continue"] });
    b.jump(start, chooseMethod);
    b.option(chooseMethod, attack, "attack", [AGGRESSIVE]);
    b.option(chooseMethod, help, "help", [UNAGGRESSIVE]);
    b.answer(attack, attackOk, true, [msg("attack_successed")]); b.answer(attack, attackFailed, false, [msg("attack_failed")]);
    subquest(sub, sel, (s) => b.jump(help, s, [msg("before_help")]),
      (f) => (f.results![receiver!] === S ? b.jump(f.uid, finishHelp, [msg("after_successed_help")]) : b.jump(f.uid, attack, [msg("after_failed_help")])));
    return { start, finishes: [attackOk, attackFailed, finishHelp] };
  });

const help = between2Quest(["can_start", "has_subquests", "can_continue"],
  (sel, i) => sel.newPerson({ restrictSocial: concurrent(i), social: partner(i) }),
  (sel, nesting, initiator, initPos, receiver, recvPos) => {
    const b = builder(sel);
    const start = b.start("help", nesting, [inPlace(H, initPos), inPlace(receiver!, recvPos)]);
    b.part(start, initiator!, ROLES.INITIATOR); b.part(start, receiver!, ROLES.RECEIVER);
    const ok = b.finish("finish_successed", start, nesting, { [initiator!]: S, [receiver!]: S }, [inPlace(H, initPos)], [reward("finish_successed")]);
    const failed = b.finish("finish_failed", start, nesting, { [initiator!]: F, [receiver!]: F }, [], [reward("finish_failed")]);
    const sub = sel.createFromPerson(nesting + 1, receiver!, { tags: ["can_continue"] });
    subquest(sub, sel, (s) => b.jump(start, s, [msg("before_help")]),
      (f) => (f.results![receiver!] === S ? b.jump(f.uid, ok, [msg("after_successed_help")]) : b.jump(f.uid, failed)));
    return { start, finishes: [ok, failed] };
  });

const helpFriendConstruct: Construct = (sel, nesting, _initiator, initPos, receiver, recvPos) => {
  const b = builder(sel);
  const start = b.start("help_friend", nesting, [inPlace(H, initPos)]);
  b.part(start, receiver!, ROLES.RECEIVER);
  const meeting = b.state("meeting", "state", { req: [inPlace(H, recvPos)] });
  const finish = b.finish("finish_meeting", start, nesting, { [receiver!]: S }, [inPlace(H, recvPos)], [reward("finish_meeting")]);
  const sub = sel.createFromPerson(nesting + 1, receiver!, { tags: ["can_continue"] });
  b.jump(start, meeting);
  subquest(sub, sel, (s) => b.jump(meeting, s, [msg("before_help")]),
    (f) => { if (f.results![receiver!] === S) b.jump(f.uid, finish, [msg("after_help")]); });
  return { start, finishes: [finish] };
};
const findFriend = (sel: Selector) => {
  if (!sel.kb.prefs.friend) throw new RollBack("preferences_friend");
  return sel.newPerson({ candidates: [sel.kb.prefs.friend] });
};
const helpFriend = between2Quest(["can_start", "has_subquests"], findFriend, helpFriendConstruct, (sel, nesting, place) => {
  const receiver = findFriend(sel);
  return helpFriendConstruct(sel, nesting, null, place, receiver, sel.placeFor(receiver));
});

const homeConstruct = (type: string, actions: [string, number][], n: number): Construct => (sel, nesting, _i, initPos, _r, recvPos) => {
  const b = builder(sel);
  const start = b.start(type, nesting, [inPlace(H, initPos)]);
  b.part(start, recvPos, ROLES.RECEIVER_POSITION);
  const arriving = b.state("arriving", "state", { req: [inPlace(H, recvPos)] });
  const chosen = sample(sel.rnd, actions, n).map(([name]) => b.state(name, "state", { acts: [msg(name), { k: "wait", t: name }] }));
  const finish = b.finish("finish", start, nesting, { [recvPos]: S }, [], [reward("finish")]);
  b.jump(start, arriving);
  [arriving, ...chosen].forEach((s, i, a) => b.jump(s, a[i + 1] ?? finish));
  return { start, finishes: [finish] };
};
/** relations.DONOTHING_TYPE: [type, duration in turns, message probability] */
export const DONOTHING_TYPE: Record<string, [number, number]> = {
  drunk_song: [6, 0.3], stagger_streets: [10, 0.3], chatting: [5, 0.3], search_old_friends: [7, 0.3], remember_names: [3, 0.3],
  speak_with_guru: [5, 0.1], stagger_holy_streets: [5, 0.1],
};
const homeActions = ["drunk_song", "stagger_streets", "chatting", "search_old_friends", "remember_names"].map((t): [string, number] => [t, 0]);
const hometownConstruct = homeConstruct("hometown", homeActions, 3);
const hometown = between2Quest(["can_start"], () => null, hometownConstruct, (sel, nesting, place) => {
  if (!sel.kb.prefs.place) throw new RollBack("preferences_hometown");
  return hometownConstruct(sel, nesting, null, place, null, sel.newPlace({ candidates: [sel.kb.prefs.place] }));
});
const pilgrimageConstruct = homeConstruct("pilgrimage", [["speak_with_guru", 0], ["stagger_holy_streets", 0]], 1);
const pilgrimage = between2Quest(["can_start"], () => null, pilgrimageConstruct,
  (sel, nesting, place) => pilgrimageConstruct(sel, nesting, null, place, null, sel.newPlace({ holy: true })));

export const HUNT_LOOPS: [number, number] = [2, 4];
const huntConstruct: Construct = (sel, nesting, _i, initPos, _r, recvPos) => {
  const mob = sel.kb.prefs.mob;
  if (!mob) throw new RollBack("preferences_mob");
  const b = builder(sel);
  const start = b.start("hunt", nesting, [inPlace(H, initPos)]);
  b.part(start, recvPos, ROLES.RECEIVER_POSITION);
  const startHunting = b.state("start_hunting", "state", { req: [inPlace(H, recvPos)] });
  const loop: string[] = [];
  const n = HUNT_LOOPS[0] + Math.floor(sel.rnd() * (HUNT_LOOPS[1] - HUNT_LOOPS[0] + 1));
  for (let i = 0; i < n; i++) {
    const hunt = b.state(`hunt_${i}`, "state", { acts: [{ k: "near", o: H, p: recvPos }] });
    const fightState = b.state(`fight_${i}`, "state", { acts: [msg("fight"), fight(false, mob)] });
    if (loop.length) b.jump(loop[loop.length - 1], hunt, [msg("start_track")]);
    b.jump(hunt, fightState);
    loop.push(hunt, fightState);
  }
  const sell = b.finish("sell_prey", start, nesting, { [recvPos]: S }, [inPlace(H, recvPos)], [reward("sell_prey")]);
  b.jump(start, startHunting, [msg("move_to_hunt")]);
  b.jump(startHunting, loop[0], [msg("start_track")]);
  b.jump(loop[loop.length - 1], sell, [msg("return_with_prey")]);
  return { start, finishes: [sell] };
};
const hunt = between2Quest(["can_start"], () => null, huntConstruct,
  (sel, nesting, place) => huntConstruct(sel, nesting, null, place, null, sel.newPlace()));

const interfereConstruct: Construct = (sel, nesting, _i, initPos, receiver, _recvPos) => {
  const b = builder(sel);
  const antagonist = sel.newPerson({ firstInitiator: false });
  const antPos = sel.placeFor(antagonist);
  const start = b.start("interfere_enemy", nesting, [inPlace(H, initPos)]);
  b.part(start, receiver!, ROLES.RECEIVER); b.part(start, antPos, ROLES.ANTAGONIST_POSITION);
  const finish = b.finish("finish", start, nesting, { [receiver!]: F, [antPos]: N }, [], [reward("finish")]);
  const sub = sel.createBetween2(nesting + 1, antagonist, receiver!, { tags: ["can_continue"] });
  subquest(sub, sel, (s) => b.jump(start, s), (f) => { if (f.results![receiver!] === F) b.jump(f.uid, finish, [msg("after_interfere")]); });
  return { start, finishes: [finish] };
};
const findEnemy = (sel: Selector) => {
  if (!sel.kb.prefs.enemy) throw new RollBack("preferences_enemy");
  return sel.newPerson({ candidates: [sel.kb.prefs.enemy] });
};
const interfereEnemy = between2Quest(["can_start", "has_subquests"], findEnemy, interfereConstruct, (sel, nesting, place) => {
  const receiver = findEnemy(sel);
  return interfereConstruct(sel, nesting, null, place, receiver, sel.placeFor(receiver));
});

const smithFind = (sel: Selector) => sel.newPerson({ professions: [PROFESSION.BLACKSMITH] });
const smithConstruct: Construct = (sel, nesting, _i, initPos, receiver, recvPos) => {
  const b = builder(sel);
  const cost = sel.kb.upgradeCost;
  const start = b.state("start_search_smith", "start", { type: "search_smith", nesting, req: [inPlace(H, initPos)], acts: [msg("intro")] });
  b.part(start, receiver!, ROLES.RECEIVER);
  const arriving = b.state("arriving", "question", { cond: [{ k: "money", o: H, money: cost }], req: [inPlace(H, recvPos)] });
  const forMoney = b.state("upgrade_for_money", "state", { acts: [{ k: "upgrade", cost }], req: [inPlace(H, recvPos)] });
  const forQuest = b.state("upgrade_for_quest", "state", { acts: [{ k: "upgrade", cost: null }], req: [inPlace(H, recvPos)] });
  const ok = b.finish("finish_successed", start, nesting, { [receiver!]: S }, [], []);
  const failed = b.finish("finish_quest_failed", start, nesting, { [receiver!]: N }, [], []);
  const sub = sel.createFromPerson(nesting + 1, receiver!, { tags: ["can_continue"] });
  b.jump(start, arriving);
  b.answer(arriving, forMoney, true);
  b.jump(forMoney, ok); b.jump(forQuest, ok);
  subquest(sub, sel, (s) => b.answer(arriving, s, false, [msg("start_quest")]),
    (f) => (f.results![receiver!] === S ? b.jump(f.uid, forQuest, [msg("quest_successed")]) : b.jump(f.uid, failed, [msg("quest_failed")])));
  b.prof(receiver!);
  return { start, finishes: [ok, failed] };
};
const searchSmith = between2Quest(["can_start", "has_subquests"], smithFind, smithConstruct, (sel, nesting, place) => {
  const receiver = smithFind(sel);
  return smithConstruct(sel, nesting, null, place, receiver, sel.placeFor(receiver));
});

/** relations.QUESTS: questgen type → [engine type, priority, quest type, allowed for cards] */
export const QUESTS: Record<string, QuestDef> = {
  spying, hunt, hometown, search_smith: searchSmith, delivery, caravan, collect_debt: collectDebt,
  help_friend: helpFriend, interfere_enemy: interfereEnemy, help, pilgrimage,
};
export const QUEST_RECORDS: { type: string; id: string; priority: number; kind: "NORMAL" | "CHARACTER" | "UNIQUE"; cards: boolean }[] = [
  { type: "spying", id: "SPYING", priority: 1, kind: "NORMAL", cards: true },
  { type: "hunt", id: "HUNT", priority: 1, kind: "CHARACTER", cards: false },
  { type: "hometown", id: "HOMETOWN", priority: 1, kind: "CHARACTER", cards: false },
  { type: "search_smith", id: "SEARCH_SMITH", priority: 0.25, kind: "NORMAL", cards: false },
  { type: "delivery", id: "DELIVERY", priority: 1, kind: "NORMAL", cards: true },
  { type: "caravan", id: "CARAVAN", priority: 1, kind: "NORMAL", cards: true },
  { type: "collect_debt", id: "COLLECT_DEBT", priority: 1, kind: "NORMAL", cards: true },
  { type: "help_friend", id: "HELP_FRIEND", priority: 1, kind: "CHARACTER", cards: false },
  { type: "interfere_enemy", id: "INTERFERE_ENEMY", priority: 1, kind: "CHARACTER", cards: false },
  { type: "help", id: "HELP", priority: 1, kind: "NORMAL", cards: true },
  { type: "pilgrimage", id: "PILGRIMAGE", priority: 0.1, kind: "UNIQUE", cards: false },
];

// ---------- transformators.py ----------
const jumpsFrom = (kb: KB, s: string) => Object.values(kb.jumps).filter((j) => j.from === s);
const jumpsTo = (kb: KB, s: string) => Object.values(kb.jumps).filter((j) => j.to === s);
export function activateEvents(kb: Gen, rnd: Rnd) {
  const removed = new Set<string>(), chosen = new Set<string>();
  for (const members of kb.events) {
    const present = members.filter((m) => kb.states[m]);
    if (!present.length) throw new RollBack("event without members");
    chosen.add(choice(rnd, present));
    present.forEach((m) => removed.add(m));
  }
  for (const m of removed) if (!chosen.has(m)) delete kb.states[m];
  kb.events = [];
}
export function removeRestrictedStates(kb: Gen) {
  for (const f of Object.values(kb.states)) {
    if (f.k !== "finish" && f.k !== "fake") continue;
    for (const r of kb.restr) {
      const res = f.results?.[r.o];
      if ((r.k === "onlyGood" && res !== undefined && res !== S) || (r.k === "onlyBad" && res !== undefined && res !== F)
        || (r.k === "exceptBad" && res === F) || (r.k === "exceptGood" && res === S)) delete kb.states[f.uid];
    }
  }
}
const isExternal = (s: QState) => (s.k === "start" || s.k === "finish") && s.nesting === 0;
export function removeBrokenStates(kb: KB) {
  for (const s of Object.values(kb.states)) if (s.k === "fake") delete kb.states[s.uid];
  for (;;) {
    const states: string[] = [];
    for (const s of Object.values(kb.states)) {
      if (s.k === "start" && isExternal(s)) continue;
      if (!jumpsTo(kb, s.uid).length) { states.push(s.uid); continue; }
      if (s.k === "finish" && isExternal(s)) continue;
      if (s.k === "question") {
        const a = jumpsFrom(kb, s.uid).filter((j) => j.k === "answer");
        if (!(a.length === 2 && a[0].cond !== a[1].cond)) states.push(s.uid);
        continue;
      }
      if (!jumpsFrom(kb, s.uid).length) states.push(s.uid);
    }
    states.forEach((s) => delete kb.states[s]);
    const jumps = new Set<string>();
    for (const j of Object.values(kb.jumps)) {
      if (kb.states[j.from] && kb.states[j.to]) continue;
      jumps.add(j.uid);
      if (j.k === "option") for (const l of kb.links) if (l.includes(j.uid)) l.forEach((o) => jumps.add(o));
    }
    jumps.forEach((j) => delete kb.jumps[j]);
    if (!states.length && !jumps.size) break;
  }
}
export function determineDefaultChoices(kb: KB, rnd: Rnd, preferred: number[] = []) {
  const processed = new Set<string>(), restricted = new Set<string>(), linked: Record<string, string[]> = {};
  for (const l of kb.links) for (const o of l) linked[o] = l;
  for (const c of Object.values(kb.states)) {
    if (c.k !== "choice" || processed.has(c.uid)) continue;
    processed.add(c.uid);
    const options = jumpsFrom(kb, c.uid).filter((j) => j.k === "option" && !restricted.has(j.uid));
    if (!options.length) continue;
    let filtered = preferred.length ? options.filter((o) => o.markers!.some((m) => preferred.includes(m))) : [];
    if (!filtered.length) filtered = options;
    const def = choice(rnd, filtered);
    for (const lo of linked[def.uid] ?? []) {
      if (lo === def.uid || !kb.jumps[lo]) continue;
      const lc = kb.jumps[lo].from;
      if (processed.has(lc)) throw new RollBack("linked option with processed choice");
      processed.add(lc);
      kb.paths[lc] = { o: lo, d: true };
    }
    for (const u of options) if (u.uid !== def.uid) for (const lo of linked[u.uid] ?? []) restricted.add(lo);
    kb.paths[c.uid] = { o: def.uid, d: true };
  }
}
export function changeChoice(kb: KB, option: string, def: boolean) {
  kb.paths[kb.jumps[option].from] = { o: option, d: def };
  const link = kb.links.find((l) => l.includes(option));
  for (const lo of link ?? []) if (lo !== option && kb.jumps[lo]) kb.paths[kb.jumps[lo].from] = { o: lo, d: def };
}
function referenced(kb: KB): Set<string> {
  const used = new Set<string>();
  const add = (x: any) => { for (const k of ["o", "p", "from", "to", "mob"]) if (typeof x[k] === "string") used.add(x[k]); };
  for (const s of Object.values(kb.states)) { s.req.forEach(add); s.acts.forEach(add); s.cond?.forEach(add); Object.keys(s.results ?? {}).forEach((u) => used.add(u)); }
  for (const j of Object.values(kb.jumps)) { j.sa.forEach(add); j.ea.forEach(add); }
  for (const p of kb.parts) used.add(p.who);
  return used;
}
/** remove_unused_actors: also drops conditions and restrictions — what is left is the quest itself */
export function finalize(kb: Gen): KB {
  const used = referenced(kb);
  const actors: Record<string, QActor> = {};
  for (const a of Object.values(kb.actors)) if (used.has(a.uid) || a.k === "hero") actors[a.uid] = a;
  const states = new Set(Object.keys(kb.states));
  return {
    actors, states: kb.states, jumps: kb.jumps,
    links: kb.links.map((l) => l.filter((o) => kb.jumps[o])).filter((l) => l.length > 1),
    paths: kb.paths, parts: kb.parts.filter((p) => states.has(p.start)), prof: kb.prof.filter((p) => used.has(p)), ptr: kb.ptr,
  };
}

/** restrictions.py (QUEST_RESTRICTIONS): a graph that the machine can walk from the start to a finish */
export function validate(kb: KB) {
  const starts = Object.values(kb.states).filter((s) => s.k === "start" && !jumpsTo(kb, s.uid).length);
  if (starts.length !== 1) throw new RollBack("single start");
  if (!Object.values(kb.states).some((s) => s.k === "finish" && isExternal(s))) throw new RollBack("no finish");
  for (const s of Object.values(kb.states)) {
    const out = jumpsFrom(kb, s.uid);
    if (s.k === "finish" && isExternal(s)) { if (out.length) throw new RollBack("jumps from finish"); continue; }
    if (!out.length) throw new RollBack(`no jumps from ${s.uid}`);
    if (s.k === "choice") { if (!out.every((j) => j.k === "option") || !kb.paths[s.uid]) throw new RollBack(`choice ${s.uid}`); }
    else if (s.k === "question") { if (out.length !== 2 || !out.every((j) => j.k === "answer") || out[0].cond === out[1].cond) throw new RollBack(`question ${s.uid}`); }
    else if (out.length !== 1) throw new RollBack(`multiple jumps from ${s.uid}`);
  }
  // connected and acyclic
  const seen = new Set<string>(), stack = new Set<string>();
  const visit = (u: string) => {
    if (stack.has(u)) throw new RollBack("circle");
    if (seen.has(u)) return;
    seen.add(u); stack.add(u);
    for (const j of jumpsFrom(kb, u)) visit(j.to);
    stack.delete(u);
  };
  visit(starts[0].uid);
  if (seen.size !== Object.keys(kb.states).length) throw new RollBack("not connected");
}

// ---------- knowledge base of the world + generation (game/quests/logic.py) ----------
export type QuestTargetSpec =
  | { kind: "place"; placeId: number; action: "help" | "harm" }
  | { kind: "person"; personId: number; action: "help" | "harm" }
  | { kind: "emissary"; emissaryId: number; placeId: number; action: "help" | "harm" };

function worldKB(w: QWorld, withRestrictions: boolean): Gen {
  const kb: Gen = {
    actors: { [H]: { uid: H, k: "hero", id: 0 } }, states: {}, jumps: {}, links: [], paths: {}, parts: [], prof: [], ptr: { s: null, j: null },
    events: [], located: {}, restr: [], notFirst: new Set(), social: [], prefs: {}, upgradeCost: w.upgradeCost,
  };
  const place = (id: number, holy = false) => { const u = uid.place(id); kb.actors[u] ??= { uid: u, k: "place", id, holy }; return u; };
  for (const p of w.places) place(p.id, p.holy);
  place(w.heroPlace);
  kb.located[H] = uid.place(w.heroPlace);
  const person = (p: { id: number; place: number; prof: number; weight?: number }) => {
    const u = uid.person(p.id);
    if (!kb.actors[u]) { place(p.place); kb.actors[u] = { uid: u, k: "person", id: p.id, prof: p.prof }; kb.located[u] = uid.place(p.place); }
    if (p.weight !== undefined) (kb.weights ??= {})[u] = p.weight;
    return u;
  };
  const inRegion = new Set(w.places.map((p) => p.id).concat(w.heroPlace));
  for (const p of w.persons) if (inRegion.has(p.place)) person(p);
  const byId = (id: number) => w.persons.find((p) => p.id === id);
  if (w.prefs.mob !== undefined) { const u = uid.mob(w.prefs.mob); kb.actors[u] = { uid: u, k: "mob", id: w.prefs.mob }; kb.prefs.mob = u; }
  if (w.prefs.place !== undefined) kb.prefs.place = place(w.prefs.place);
  if (w.prefs.friend !== undefined && byId(w.prefs.friend)) { kb.prefs.friend = person(byId(w.prefs.friend)!); kb.restr.push({ k: "exceptBad", o: kb.prefs.friend }); }
  if (w.prefs.enemy !== undefined && byId(w.prefs.enemy)) { kb.prefs.enemy = person(byId(w.prefs.enemy)!); kb.restr.push({ k: "exceptGood", o: kb.prefs.enemy }); }
  for (const [from, to, type] of w.social ?? []) {
    const a = uid.person(from), b = uid.person(to);
    if (kb.actors[a] && kb.actors[b]) kb.social.push({ from: b, to: a, type });
  }
  if (withRestrictions) {
    // race relations (api/_lib/race_relations.ts): only for Masters of the quest region who aren't the hero's chosen friend / enemy
    const chosen = new Set([kb.prefs.friend, kb.prefs.enemy]);
    for (const [ids, k] of [[w.grudges, "exceptGood"], [w.sympathies, "exceptBad"]] as const) for (const id of ids ?? []) {
      const u = uid.person(id);
      if (kb.actors[u] && !chosen.has(u)) kb.restr.push({ k, o: u });
    }
  }
  if (withRestrictions) for (const id of w.notFirst ?? []) if (byId(id)?.place === w.heroPlace) kb.notFirst.add(uid.person(id));
  return kb;
}
function removeRestrictions(kb: Gen, kinds: Restriction[], ...objects: string[]) {
  kb.restr = kb.restr.filter((r) => !(kinds.includes(r.k) && objects.includes(r.o)));
}
function applyAction(kb: Gen, action: "help" | "harm", ...objects: string[]) {
  if (action === "help") { removeRestrictions(kb, ["onlyBad", "exceptGood"], ...objects); for (const o of objects.slice(0, 1)) kb.restr.push({ k: "onlyGood", o }); }
  else { removeRestrictions(kb, ["onlyGood", "exceptBad"], ...objects); for (const o of objects.slice(0, 1)) kb.restr.push({ k: "onlyBad", o }); }
}

/** _create_random_quest_for_hero: one try for one start quest type; throws RollBack when the world can't give it */
export function createQuest(w: QWorld, type: string, rnd: Rnd, target?: QuestTargetSpec, withRestrictions = true): KB {
  // a quest the player asked for (card, emissary) ignores race grudges and sympathies: the player's intent wins
  const kb = worldKB(target ? { ...w, grudges: undefined, sympathies: undefined } : w, withRestrictions);
  const sel = new Selector(kb, rnd, 0);
  const opts = { allowed: [type], excluded: [], tags: ["can_start"] };
  if (!target) { sel.reserve(uid.place(w.heroPlace)); sel.createFromPlace(0, uid.place(w.heroPlace), opts); }
  else if (target.kind === "place") {
    const pu = uid.place(target.placeId);
    kb.actors[pu] ??= { uid: pu, k: "place", id: target.placeId };
    // place_quest_constructor_fabric: the place and all its persons get only good (or only bad) branches
    if (target.action === "help") kb.restr.push({ k: "onlyGood", o: pu }); else kb.restr.push({ k: "onlyBad", o: pu });
    for (const p of w.persons.filter((x) => x.place === target.placeId)) {
      const u = uid.person(p.id);
      if (!kb.actors[u]) { kb.actors[u] = { uid: u, k: "person", id: p.id, prof: p.prof }; kb.located[u] = pu; }
      applyAction(kb, target.action, u, pu);
    }
    sel.reserve(pu);
    sel.createFromPlace(0, pu, opts);
  } else if (target.kind === "person") {
    const p = w.persons.find((x) => x.id === target.personId);
    if (!p) throw new RollBack("no person");
    const u = uid.person(p.id), pu = uid.place(p.place);
    kb.actors[pu] ??= { uid: pu, k: "place", id: p.place };
    if (!kb.actors[u]) { kb.actors[u] = { uid: u, k: "person", id: p.id, prof: p.prof }; kb.located[u] = pu; }
    applyAction(kb, target.action, u, pu);
    sel.reserve(u); sel.reserve(pu);
    sel.createFromPerson(0, u, opts);
  } else {
    const u = uid.emissary(target.emissaryId), pu = uid.place(target.placeId);
    kb.actors[pu] ??= { uid: pu, k: "place", id: target.placeId };
    kb.actors[u] = { uid: u, k: "person", id: target.emissaryId, emissary: true, prof: PROFESSION.NONE };
    kb.located[u] = pu;
    applyAction(kb, target.action, u, pu);
    sel.reserve(u); sel.reserve(pu);
    sel.createFromPerson(0, u, opts);
  }
  activateEvents(kb, rnd);
  removeRestrictedStates(kb);
  removeBrokenStates(kb);
  determineDefaultChoices(kb, rnd, w.markers);
  const out = finalize(kb);
  validate(out);
  return out;
}

/** create_random_quest_with_constructor: types in priority order, each retried; without restrictions as the last resort */
export function generateQuest(w: QWorld, types: string[], rnd: Rnd, target?: QuestTargetSpec, retries = 3, excluded: string[] = []): KB | null {
  const attempt = (withRestrictions: boolean, skip: string[]) => {
    for (const type of types) {
      if (skip.includes(type)) continue;
      for (let i = 0; i < retries; i++) {
        try { return createQuest(w, type, rnd, target, withRestrictions); }
        catch (e) { if (!(e instanceof RollBack)) throw e; }
      }
    }
    return null;
  };
  return attempt(true, excluded) ?? (target ? null : attempt(false, []));
}

/** shuffle_values_by_priority */
export function shuffleByPriority<T>(items: [T, number][], rnd: Rnd): T[] {
  const rest = items.filter(([, p]) => p > 0), out: T[] = [];
  while (rest.length) {
    let r = rnd() * rest.reduce((s, [, p]) => s + p, 0), i = 0;
    for (; i < rest.length - 1; i++) { r -= rest[i][1]; if (r <= 0) break; }
    out.push(rest.splice(i, 1)[0][0]);
  }
  return out;
}

// ---------- machine.py ----------
export interface Interpreter {
  check(r: Req): boolean;
  satisfy(r: Req): void;
  act(a: Act): void;
  onStart(s: QState): void;
  onFinish(s: QState): void;
  /** on_jump_end of an Option: the markers it carries and whether it was the hero's own choice */
  onOption(j: QJump, def: boolean): void;
}
export const startState = (kb: KB) => Object.values(kb.states).find((s) => s.k === "start" && !jumpsTo(kb, s.uid).length)!;
export const currentState = (kb: KB) => (kb.ptr.s ? kb.states[kb.ptr.s] : null);
export function nextState(kb: KB): QState | null {
  if (!kb.ptr.s) return startState(kb);
  return kb.ptr.j ? kb.states[kb.jumps[kb.ptr.j].to] : null;
}
export const isProcessed = (kb: KB) => { const s = currentState(kb); return !!s && s.k === "finish" && s.nesting === 0; };
function availableJumps(kb: KB, s: QState, it: Interpreter): QJump[] {
  if (s.k === "choice") return kb.paths[s.uid] ? [kb.jumps[kb.paths[s.uid].o]] : [];
  if (s.k === "question") {
    const cond = (s.cond ?? []).every((r) => it.check(r));
    return jumpsFrom(kb, s.uid).filter((j) => j.k === "answer" && j.cond === cond);
  }
  return jumpsFrom(kb, s.uid);
}
function nextJump(kb: KB, s: QState, it: Interpreter, rnd: Rnd): QJump {
  const jumps = availableJumps(kb, s, it);
  if (!jumps.length) throw new Error(`no jumps from ${s.uid}`);
  return choice(rnd, jumps);
}
const doActions = (acts: Act[], it: Interpreter) => acts.forEach((a) => it.act(a));
export function step(kb: KB, it: Interpreter, rnd: Rnd = Math.random) {
  const next = nextState(kb);
  if (next) {
    const jump = kb.ptr.j ? kb.jumps[kb.ptr.j] : null;
    kb.ptr = { s: next.uid, j: null };
    if (jump) {
      doActions(jump.ea, it);
      if (jump.k === "option") it.onOption(jump, kb.paths[jump.from]?.d ?? true);
    }
    if (next.k === "start") it.onStart(next);
    doActions(next.acts, it);
    if (next.k === "finish") it.onFinish(next);
  } else {
    const jump = nextJump(kb, currentState(kb)!, it, rnd);
    kb.ptr = { s: kb.ptr.s, j: jump.uid };
    doActions(jump.sa, it);
  }
}
export const unsatisfied = (s: QState, it: Interpreter) => s.req.filter((r) => !it.check(r));
export function canDoStep(kb: KB, it: Interpreter) {
  if (isProcessed(kb)) return false;
  if (!kb.ptr.j && kb.ptr.s) return true;
  const next = nextState(kb);
  return !!next && (!kb.ptr.s || !unsatisfied(next, it).length);
}
/** do_step: a step, or a call to satisfy the first unmet requirement of the next state; false when the quest is over */
export function doStep(kb: KB, it: Interpreter, rnd: Rnd = Math.random): boolean {
  if (canDoStep(kb, it)) { step(kb, it, rnd); return true; }
  if (isProcessed(kb)) return false;
  const next = nextState(kb);
  if (next) { const r = unsatisfied(next, it)[0]; if (r) it.satisfy(r); }
  return true;
}
/** get_nearest_choice: the first choice ahead on the current path (before a question, a finish or a nested start) */
export function nearestChoice(kb: KB, it: Interpreter, rnd: Rnd = Math.random): { choice: QState; options: QJump[]; path: { o: string; d: boolean } } | null {
  let s: QState | null = currentState(kb) ?? startState(kb);
  let first = true;
  const seen = new Set<string>();
  while (s && s.k !== "finish" && s.k !== "question" && (first || s.k !== "start") && !seen.has(s.uid)) {
    first = false; seen.add(s.uid);
    if (s.k === "choice") {
      const path = kb.paths[s.uid];
      return path ? { choice: s, options: jumpsFrom(kb, s.uid).filter((j) => j.k === "option"), path } : null;
    }
    const jumps = availableJumps(kb, s, it);
    if (jumps.length !== 1) return null;
    s = kb.states[jumps[0].to];
  }
  return null;
}
/** QuestPrototype.make_choice: only while the choice is still the hero's own */
export function makeChoice(kb: KB, option: string, it: Interpreter, rnd: Rnd = Math.random): boolean {
  const near = nearestChoice(kb, it, rnd);
  if (!near || !kb.jumps[option] || kb.jumps[option].from !== near.choice.uid) return false;
  if (!near.options.some((o) => o.uid === option) || !near.path.d) return false;
  changeChoice(kb, option, false);
  // sync_pointer: if the hero is already on the way out of this choice, turn to the new option
  const cur = currentState(kb);
  if (cur && cur.uid === near.choice.uid && kb.ptr.j && kb.ptr.j !== option) {
    kb.ptr = { s: cur.uid, j: option };
    doActions(kb.jumps[option].sa, it);
  }
  return true;
}

/** analysers.percents_collector, simplified: share of the longest remaining path to the outer finish */
export function percents(kb: KB): number {
  const memo = new Map<string, number>();
  const longest = (u: string): number => {
    if (memo.has(u)) return memo.get(u)!;
    memo.set(u, 0);
    const out = jumpsFrom(kb, u);
    const v = out.length ? 1 + Math.max(...out.map((j) => longest(j.to))) : 0;
    memo.set(u, v);
    return v;
  };
  const total = longest(startState(kb).uid);
  const cur = currentState(kb);
  if (!cur || !total) return 0;
  return Math.max(0, Math.min(1, 1 - longest(cur.uid) / total));
}
/** participants of a (sub)quest by role */
export const participants = (kb: KB, start: string) => kb.parts.filter((p) => p.start === start);
