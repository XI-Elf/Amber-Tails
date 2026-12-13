// «Гильдии и Книга Судеб» on the World tab: guilds, their emissaries and bills (stage 3 of the The Tale port).
import { useEffect, useState } from "react";
import {
  ABILITIES, ATTRIBUTES_FOR_PARTICIPATE_IN_PVP, BILL_TYPES, CLAN_PROPERTIES, EVENTS, PRICE_CREATE_EMISSARY, TRAITS, clanLabel, clanLevel,
  emissariesMaximum, eventDays, eventPointsCost, eventPowerCost, fightersMaximum, freeQuestsMaximum, isPlaceLeader, levelUpCost, pointsGain,
  protectoratBonus, protectoratRegion, SOCIAL_TYPES, type Bill, type Clan, type Emissary,
} from "../api/_lib/politics";
import { buildingPositions, conversionName, CONVERSIONS, RESOURCES } from "../api/_lib/cities";
import { RACE_INFO } from "../api/_lib/setting";
import { hexInfo, hexRef, MAP_W, MODIFIERS, PERSONS, PLACES, SPECIALIZATIONS, setWorld, type WorldState } from "../api/_lib/world";
import { gameCall, supabase } from "./supabase";
import { marketBasis, marketMode, openConflicts, type CityCase } from "../api/_lib/city_policy";
import { openOrders } from "../api/_lib/supply";
import { BASIS_NAMES, MODE_NAMES, peopleName, TEXTS as RACE_TEXTS } from "../api/_lib/race_texts";

type Hero = { name: string; level: number; clanId?: string | null };
const date = (t: number) => new Date(t).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
const placeName = (id: number) => PLACES[id]?.name ?? "?";
const sortedCities = () => [...PLACES].sort((a, b) => a.name.localeCompare(b.name, "ru"));
const personName = (id: number | undefined) => (id !== undefined && PERSONS[id] ? `Мастер ${PERSONS[id].name[0]} (${placeName(PERSONS[id].place)})` : "?");

function billText(b: Bill) {
  if (b.type === "PLACE_CHANGE_MODIFIER") return `${placeName(b.place)}: специализация «${b.value === "NONE" ? "без специализации" : MODIFIERS[b.value!]?.name}»`;
  if (b.type === "ROAD_CREATE") return `Проложить дорогу ${placeName(b.place)} — ${placeName(Number(b.value))}`;
  if (b.type === "ROAD_DESTROY") return `Забросить дорогу ${placeName(b.place)} — ${placeName(Number(b.value))}`;
  if (b.type === "EXPEDITION") { const c = Number(b.value); return `Экспедиция из ${PLACES[b.place]?.forms[1] ?? "?"} к земле ${hexRef(c)}: «${b.text}»`; }
  if (b.type === "HEX_LEGEND") { const c = Number(b.value); return `Легенда земли ${hexRef(c)}${b.name ? `, новое имя «${b.name}»` : ""}: «${b.text}»`; }
  const d = b.data ?? {};
  switch (b.type) {
    case "PLACE_RENAMING": return `Переименовать ${placeName(b.place)} в «${b.name}»`;
    case "PLACE_DESCRIPTION": return `Новое описание ${PLACES[b.place]?.forms[1] ?? "?"}: «${b.text}»`;
    case "PLACE_CHANGE_RACE": return `${placeName(b.place)}: официальный народ — ${RACE_INFO[b.value!]?.many ?? b.value}`;
    case "PLACE_CHANGE_TAX_SIZE_BORDER": return `${placeName(b.place)}: поддерживать пошлиной размер ${b.value}`;
    case "PLACE_RESOURCE_EXCHANGE": return `${placeName(b.place)} отдаёт ${RESOURCES[d.resource1!]?.name}, ${placeName(d.place2!)} отдаёт ${RESOURCES[d.resource2!]?.name}`;
    case "PLACE_RESOURCE_CONVERSION": return `${placeName(b.place)}: ${CONVERSIONS[d.conversion!] ? conversionName(d.conversion!) : "?"}`;
    case "BILL_DECLINE": return `Отменить закон №${d.bill}`;
    case "BUILDING_CREATE": return `${personName(d.person)} возводит «${b.name}»`;
    case "BUILDING_DESTROY": return `Разрушить постройку: ${personName(d.person)}`;
    case "BUILDING_RENAMING": return `Переименовать постройку (${personName(d.person)}) в «${b.name}»`;
    case "PERSON_MOVE": return `${personName(d.person)} переезжает в ${placeName(d.place2!)}`;
    case "PERSON_ADD_SOCIAL_CONNECTION": return `${personName(d.person)} и ${personName(d.person2)}: ${SOCIAL_TYPES[d.connection!] ?? "?"}`;
    case "PERSON_REMOVE_SOCIAL_CONNECTION": return `Разорвать связь: ${personName(d.person)} и ${personName(d.person2)}`;
    case "PERSON_CHRONICLE": return `Летопись: ${personName(d.person)}: «${b.text}»`;
    case "EMISSARY_CHRONICLE": return `Летопись эмиссара №${d.emissary}: «${b.text}»`;
    case "ROAD_CHANGE": return `Проложить заново дорогу ${placeName(b.place)} — ${placeName(Number(b.value))}`;
  }
  return `Летопись ${placeName(b.place)}: «${b.text}»`;
}

export default function Politics({ world, onWorld, section = "guilds" }: { section?: "guilds" | "fates"; world: WorldState; onWorld: (w: WorldState) => void }) {
  const [hero, setHero] = useState<Hero | null>(null);
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) gameCall("state").then((r) => { setHero(r.hero); setKey(r.memberKey || ""); }).catch(() => {});
    });
  }, []);

  async function act(op: string, extra: Record<string, unknown> = {}) {
    setBusy(true); setMsg("");
    try {
      const r = await gameCall("politics", { op, ...extra });
      setHero(r.hero); setKey(r.memberKey || "");
      if (r.world) { setWorld(r.world); onWorld(r.world); }
      setMsg(r.actionError || "Готово.");
    } catch (x) { setMsg((x as Error).message); }
    setBusy(false);
  }

  const clans = Object.values(world.clans ?? {}).sort((a, b) => Object.keys(b.members).length - Object.keys(a.members).length);
  const ems = world.emissaries ?? [];
  const bills = world.bills ?? [];
  const my = hero?.clanId ? world.clans?.[hero.clanId] : undefined;
  const leader = !!my && my.leader === key;

  return (
    <section className="card politics">
      <h2>{section === "guilds" ? "Гильдии" : "Книга Судеб"}</h2>
      <p className="muted small">
        Игроки объединяются в гильдии, гильдии отправляют в города эмиссаров, а законы для городов принимаются
        голосованием в Книге Судеб. Задания героев-участников в городе с эмиссаром их гильдии приносят эмиссару половину влияния.
        Эмиссар без влияния каждый день теряет здоровье и в конце концов гибнет.
        Мероприятия эмиссаров приносят гильдии опыт, на который она растит свои параметры, а «Переворот» делает гильдию протектором города:
        её мероприятия в связанных дорогами городах-протекторатах работают сильнее.
      </p>
      {!hero && <p className="small muted">Войдите и создайте героя, чтобы вступить в гильдию и голосовать.</p>}
      {msg && <p className="small">{msg}</p>}

      {section === "guilds" && <>
      <h3>Гильдии <span className="muted small">{clans.length}</span></h3>
      {clans.length === 0 && <p className="muted small">Пока ни одной гильдии.</p>}
      <ul className="plain">
        {clans.map((c) => (
          <li key={c.id}>
            <b>{clanLabel(c)}</b> <span className="muted small">с {date(c.createdAt)} · участников {Object.keys(c.members).length}/{fightersMaximum(c)} · очков действий {Math.floor(c.points)} (+{pointsGain(c)} в день) · опыт {Math.floor(c.exp ?? 0)} · свободных заданий {c.freeQuests ?? 0}/{freeQuestsMaximum(c)}</span>
            <ClanLevels c={c} />
            {protectorates(world, c.id).length > 0 && <div className="small">Протекторат: {protectorates(world, c.id).join(", ")}</div>}
            <div className="small">{Object.entries(c.members).map(([k, n]) => (k === c.leader ? `${n} (глава)` : n)).join(", ")}</div>
            {hero && !hero.clanId && <button disabled={busy} onClick={() => act("clan_join", { clanId: c.id })}>Вступить</button>}
            {my?.id === c.id && <button className="ghost" disabled={busy} onClick={() => act("clan_leave")}>Покинуть гильдию</button>}
          </li>
        ))}
      </ul>
      {hero && !hero.clanId && <ClanForm busy={busy} onCreate={(name, abbr) => act("clan_create", { name, abbr })} />}

      <h3>Эмиссары <span className="muted small">{ems.length}</span></h3>
      {ems.length === 0 && <p className="muted small">Эмиссаров пока нет.</p>}
      <ul className="plain">
        {ems.map((e) => <EmissaryRow key={e.id} e={e} world={world} mine={leader && e.clan === my!.id} member={!!my} busy={busy} act={act} />)}
      </ul>
      {leader && (
        <EmissaryForm busy={busy} points={my!.points} count={ems.filter((e) => e.clan === my!.id).length} max={emissariesMaximum(my!)} onCreate={(o) => act("emissary_create", o)} />
      )}

      </>}

      {section === "fates" && <>
      <CityAffairs world={world} hero={hero} myKey={key} busy={busy} act={act} />

      <h3>Книга Судеб</h3>
      {bills.length === 0 && <p className="muted small">Законов пока не предлагали.</p>}
      <ul className="plain">
        {[...bills].reverse().map((b) => {
          const votes = Object.values(b.votes), yes = votes.filter((v) => v > 0).length;
          return (
            <li key={b.id}>
              <b>{billText(b)}</b>
              <div className="small muted">
                {BILL_TYPES[b.type]} · предложил {b.authorName} {date(b.createdAt)} ·{" "}
                {b.state === "voting" ? `голосование до ${new Date(b.endsAt).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}, «за» ${yes}, «против» ${votes.length - yes}`
                  : `${b.state === "accepted" ? "принят" : "отклонён"} (${b.result})`}
              </div>
              {hero && b.state === "voting" && (
                <span>
                  <button disabled={busy || b.votes[key] === 1} onClick={() => act("bill_vote", { billId: b.id, vote: 1 })}>За</button>{" "}
                  <button disabled={busy || b.votes[key] === -1} onClick={() => act("bill_vote", { billId: b.id, vote: -1 })}>Против</button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {hero && <BillForm world={world} busy={busy} onCreate={(o) => act("bill_create", o)} />}
      <p className="muted small">Закон голосуется 4 дня и принимается, если «за» не меньше 60% голосов. Предлагать законы можно с 5-го уровня.</p>
      </>}
    </section>
  );
}

function ClanForm({ busy, onCreate }: { busy: boolean; onCreate: (name: string, abbr: string) => void }) {
  const [name, setName] = useState(""), [abbr, setAbbr] = useState("");
  return (
    <details>
      <summary className="small">Основать гильдию (с 10-го уровня или картой «Братство»)</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onCreate(name, abbr); }}>
        <label>Название<input required minLength={3} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Сокращение<input required minLength={2} maxLength={5} value={abbr} onChange={(e) => setAbbr(e.target.value)} /></label>
        <button className="primary" disabled={busy}>Основать</button>
      </form>
    </details>
  );
}

function protectorates(world: WorldState, clanId: string) {
  return Object.entries(world.protector ?? {}).filter(([, c]) => c === clanId).map(([p]) => placeName(Number(p)));
}

function ClanLevels({ c }: { c: Clan }) {
  return (
    <div className="small muted">
      {Object.entries(CLAN_PROPERTIES).map(([k, p]) => {
        const cost = levelUpCost(c, k);
        return <span key={k}>{p.name}: ур. {clanLevel(c, k)}{cost === null ? " (максимум)" : ` (следующий за ${cost} опыта)`}; </span>;
      })}
    </div>
  );
}

function EmissaryRow({ e, world, mine, member, busy, act }: {
  e: Emissary; world: WorldState; mine: boolean; member: boolean; busy: boolean; act: (op: string, o?: Record<string, unknown>) => void;
}) {
  const clan = world.clans?.[e.clan];
  const [ev, setEv] = useState("REST"), [days, setDays] = useState(7), [to, setTo] = useState(e.place === 0 ? 1 : 0), [name, setName] = useState("");
  const allowed = eventDays(ev);
  const d = allowed.includes(days) ? days : allowed[allowed.length - 1];
  const total = Object.values(e.abilities).reduce((s, v) => s + v, 0);
  const bonus = protectoratBonus(world, e);
  const abilities = Object.entries(e.abilities).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]);
  return (
    <li>
      <b>{e.name}</b> <span className="muted small">{clan ? clanLabel(clan) : ""} · {placeName(e.place)}{isPlaceLeader(world, e) ? " · среди лидеров города" : ""}{world.protector?.[e.place] === e.clan ? ` · протекторат (${protectoratRegion(world, e.place).length} гор., бонус +${Math.round(bonus * 100)}%)` : ""}</span>
      <div className="small">здоровье {Math.round(e.health)}/{e.maxHealth} · влияние {Math.round(e.power)} · способности {Math.round(total)}{total >= ATTRIBUTES_FOR_PARTICIPATE_IN_PVP ? " (может участвовать в борьбе гильдий)" : ""}
        {abilities.length > 0 && <>: {abilities.map(([k, v]) => `${ABILITIES[k].name} ${Math.round(v)}`).join(", ")}</>}</div>
      {e.traits && <div className="small muted">Черты: {e.traits.map((t) => <span key={t} title={TRAITS[t]?.desc}>{TRAITS[t]?.positive ? "＋" : "−"}{TRAITS[t]?.name}; </span>)}</div>}
      {e.events.map((x) => (
        <div key={x.type} className="small">
          «{EVENTS[x.type]?.name}» до {date(x.until)}: {x.type === "RELOCATION" ? `переезд в ${placeName(x.place ?? -1)}.` : x.type === "RENAME" ? `новое имя «${x.name}».` : EVENTS[x.type]?.desc(x.raw, EVENTS[x.type]?.protectorat ? bonus : 0)}{EVENTS[x.type]?.leaders && !isPlaceLeader(world, e) ? " (не действует: эмиссар не среди трёх самых влиятельных в городе)" : ""}
          {mine && <> <button className="ghost" disabled={busy} onClick={() => act("emissary_stop", { emissaryId: e.id, event: x.type })}>Остановить</button></>}
        </div>
      ))}
      {member && (
        <span className="small">
          Свободное задание гильдии:{" "}
          <button disabled={busy} onClick={() => act("clan_quest", { emissaryId: e.id })}>помочь</button>{" "}
          <button className="ghost" disabled={busy} onClick={() => act("clan_quest", { emissaryId: e.id, harm: true })}>навредить</button>
        </span>
      )}
      {mine && (
        <details>
          <summary className="small">Распоряжения</summary>
          <div className="form">
            <label>Мероприятие
              <select value={ev} onChange={(x) => setEv(x.target.value)}>
                {Object.entries(EVENTS).map(([k, def]) => <option key={k} value={k}>{def.name}{def.leaders ? " (только для лидеров города)" : ""}</option>)}
              </select>
            </label>
            <p className="small muted">{EVENTS[ev].desc(Math.ceil(EVENTS[ev].abilities.reduce((s, a) => s + (e.abilities[a] || 0), 0) / EVENTS[ev].abilities.length), EVENTS[ev].protectorat ? bonus : 0)}</p>
            {allowed.length > 1
              ? <label>Дней<select value={d} onChange={(x) => setDays(Number(x.target.value))}>{allowed.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
              : <p className="small muted">Длительность: {allowed[0]} дн.</p>}
            {ev === "RELOCATION" && (
              <label>Переехать в
                <select value={to} onChange={(x) => setTo(Number(x.target.value))}>
                  {sortedCities().filter((c) => c.id !== e.place).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            )}
            {ev === "RENAME" && <label>Новое имя<input minLength={3} maxLength={30} value={name} onChange={(x) => setName(x.target.value)} /></label>}
            <p className="small muted">Стоит {eventPointsCost(ev, e)} очков действий и {eventPowerCost(ev, d, e)} влияния эмиссара.</p>
            <button disabled={busy} onClick={() => act("emissary_event", { emissaryId: e.id, event: ev, days: d, placeId: ev === "RELOCATION" ? to : undefined, name: ev === "RENAME" ? name : undefined })}>Начать мероприятие</button>
          </div>
        </details>
      )}
    </li>
  );
}

function EmissaryForm({ busy, points, count, max, onCreate }: { busy: boolean; points: number; count: number; max: number; onCreate: (o: Record<string, unknown>) => void }) {
  const [name, setName] = useState(""), [gender, setGender] = useState("m"), [place, setPlace] = useState(sortedCities()[0].id);
  if (count >= max) return <p className="small muted">У гильдии уже {count} эмиссара, это предел.</p>;
  return (
    <details>
      <summary className="small">Нанять эмиссара ({PRICE_CREATE_EMISSARY} очков действий, у гильдии {Math.floor(points)})</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onCreate({ name, gender, placeId: place }); }}>
        <label>Имя<input required minLength={3} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Пол<select value={gender} onChange={(e) => setGender(e.target.value)}><option value="m">мужской</option><option value="f">женский</option></select></label>
        <label>Город<select value={place} onChange={(e) => setPlace(Number(e.target.value))}>{sortedCities().map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <button className="primary" disabled={busy || points < PRICE_CREATE_EMISSARY}>Нанять</button>
      </form>
    </details>
  );
}

const TEXT_LAWS: Record<string, number> = { PLACE_CHRONICLE: 500, PERSON_CHRONICLE: 500, EMISSARY_CHRONICLE: 500, PLACE_DESCRIPTION: 1000 };
const NAME_LAWS = new Set(["PLACE_RENAMING", "BUILDING_CREATE", "BUILDING_RENAMING"]);
const PERSON_LAWS = new Set(["BUILDING_CREATE", "BUILDING_DESTROY", "BUILDING_RENAMING", "PERSON_MOVE", "PERSON_CHRONICLE", "PERSON_ADD_SOCIAL_CONNECTION", "PERSON_REMOVE_SOCIAL_CONNECTION"]);
const sel = (v: string | number, set: (v: string) => void, opts: [string | number, string][]) => (
  <select value={v} onChange={(e) => set(e.target.value)}>{opts.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
);

function BillForm({ world, busy, onCreate }: { world: WorldState; busy: boolean; onCreate: (o: Record<string, unknown>) => void }) {
  const cities = sortedCities();
  const [type, setType] = useState("PLACE_CHANGE_MODIFIER"), [place, setPlace] = useState(cities[0].id);
  const [mod, setMod] = useState("NONE"), [other, setOther] = useState(cities[1].id), [text, setText] = useState("");
  const [name, setName] = useState(""), [gen, setGen] = useState(""), [prep, setPrep] = useState("");
  const [person, setPerson] = useState(PLACES[cities[0].id].persons[0]), [person2, setPerson2] = useState(PERSONS[0].id);
  const [race, setRace] = useState(""), [size, setSize] = useState(1), [r1, setR1] = useState("PRODUCTION_SMALL"), [r2, setR2] = useState("SAFETY_SMALL");
  const [conv, setConv] = useState(Object.keys(CONVERSIONS)[0]), [conn, setConn] = useState("PARTNER"), [cell, setCell] = useState("");
  const [decl, setDecl] = useState(""), [emis, setEmis] = useState("");
  const p = PLACES[place];
  const masters = p.persons.map((i): [number, string] => [i, `${PERSONS[i].name[0]} (${RACE_INFO[PERSONS[i].race]?.one[PERSONS[i].gender === "f" ? 1 : 0] ?? PERSONS[i].race})`]);
  const allMasters = PERSONS.map((q): [number, string] => [q.id, personName(q.id)]);
  const cityOpts = (skip?: number) => cities.filter((c) => c.id !== skip).map((c): [number, string] => [c.id, c.name]);
  const races = [...new Set(p.persons.map((i) => PERSONS[i].race))];
  const resources = Object.entries(RESOURCES).filter(([k]) => !k.startsWith("TAX")).map(([k, r]): [string, string] => [k, r.name]);
  const positions = type === "BUILDING_CREATE" ? buildingPositions(world, place, (x, y) => { const h = hexInfo(x, y); return h.known && !["STORM", "SKY", "WATER", "UNKNOWN"].includes(h.terrain); }) : [];
  const declinable = (world.exchanges ?? []).map((e): [string, string] => [String(e.bill), `№${e.bill}: ${e.b === null ? placeName(e.a) + " — изменение параметров" : `${placeName(e.a)} ⇄ ${placeName(e.b)}`}`]);
  const emissaries = (world.emissaries ?? []).map((e): [string, string] => [String(e.id), `${e.name} (${placeName(e.place)})`]);
  const pickPlace = (v: string) => { const id = Number(v); setPlace(id); setPerson(PLACES[id].persons[0]); setRace(""); if (other === id) setOther(cities.find((c) => c.id !== id)!.id); };
  function submit() {
    const pos = (cell || (positions[0] ? positions[0].join(",") : "")).split(",").map(Number);
    const data: Record<string, unknown> = {
      person: PERSON_LAWS.has(type) ? person : undefined, person2: type.includes("SOCIAL") ? person2 : undefined,
      place2: type === "PERSON_MOVE" || type === "PLACE_RESOURCE_EXCHANGE" ? other : undefined,
      resource1: type === "PLACE_RESOURCE_EXCHANGE" ? r1 : undefined, resource2: type === "PLACE_RESOURCE_EXCHANGE" ? r2 : undefined,
      conversion: type === "PLACE_RESOURCE_CONVERSION" ? conv : undefined, connection: type === "PERSON_ADD_SOCIAL_CONNECTION" ? conn : undefined,
      bill: type === "BILL_DECLINE" ? Number(decl || declinable[0]?.[0]) : undefined, emissary: type === "EMISSARY_CHRONICLE" ? Number(emis || emissaries[0]?.[0]) : undefined,
      x: type === "BUILDING_CREATE" ? pos[0] : undefined, y: type === "BUILDING_CREATE" ? pos[1] : undefined,
      forms: type === "PLACE_RENAMING" ? [name, gen, prep] : undefined,
    };
    const value = type === "PLACE_CHANGE_MODIFIER" ? mod : type === "PLACE_CHANGE_RACE" ? race || races[0]
      : type === "PLACE_CHANGE_TAX_SIZE_BORDER" ? size : ["ROAD_CREATE", "ROAD_DESTROY", "ROAD_CHANGE"].includes(type) ? other : undefined;
    onCreate({ type, placeId: place, value, text: TEXT_LAWS[type] ? text : undefined, name: NAME_LAWS.has(type) ? name : undefined, data });
  }
  return (
    <details>
      <summary className="small">Предложить закон</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label>Закон{sel(type, setType, Object.entries(BILL_TYPES).filter(([k]) => k !== "EXPEDITION" && k !== "HEX_LEGEND"))}</label>
        {type !== "BILL_DECLINE" && type !== "EMISSARY_CHRONICLE" && <label>Город{sel(place, pickPlace, cityOpts())}</label>}
        {type === "PLACE_CHANGE_MODIFIER" && <label>Специализация{sel(mod, setMod, [["NONE", "без специализации"], ...SPECIALIZATIONS.map((s): [string, string] => [s, MODIFIERS[s].name])])}</label>}
        {["ROAD_CREATE", "ROAD_DESTROY", "ROAD_CHANGE", "PERSON_MOVE", "PLACE_RESOURCE_EXCHANGE"].includes(type) && (
          <label>{type === "PERSON_MOVE" ? "Куда переезжает" : "Второй город"}{sel(other, (v) => setOther(Number(v)), cityOpts(place))}</label>
        )}
        {PERSON_LAWS.has(type) && <label>Мастер{sel(person, (v) => setPerson(Number(v)), masters)}</label>}
        {type.includes("SOCIAL") && <label>Второй Мастер{sel(person2, (v) => setPerson2(Number(v)), allMasters.filter(([i]) => i !== person))}</label>}
        {type === "PERSON_ADD_SOCIAL_CONNECTION" && <label>Связь{sel(conn, setConn, Object.entries(SOCIAL_TYPES))}</label>}
        {type === "PLACE_CHANGE_RACE" && <label>Народ{sel(race || races[0], setRace, races.map((r): [string, string] => [r, RACE_INFO[r]?.many ?? r]))}</label>}
        {type === "PLACE_CHANGE_TAX_SIZE_BORDER" && <label>Размер{sel(size, (v) => setSize(Number(v)), Array.from({ length: 10 }, (_, i): [number, string] => [i + 1, String(i + 1)]))}</label>}
        {type === "PLACE_RESOURCE_EXCHANGE" && <><label>{p.name} отдаёт{sel(r1, setR1, resources)}</label><label>Второй город отдаёт{sel(r2, setR2, resources)}</label></>}
        {type === "PLACE_RESOURCE_CONVERSION" && <label>Изменение{sel(conv, setConv, Object.keys(CONVERSIONS).map((k): [string, string] => [k, conversionName(k)]))}</label>}
        {type === "BILL_DECLINE" && (declinable.length ? <label>Закон{sel(decl || declinable[0][0], setDecl, declinable)}</label> : <p className="muted small">Действующих обменов нет.</p>)}
        {type === "EMISSARY_CHRONICLE" && (emissaries.length ? <label>Эмиссар{sel(emis || emissaries[0][0], setEmis, emissaries)}</label> : <p className="muted small">Эмиссаров нет.</p>)}
        {type === "BUILDING_CREATE" && <label>Место{sel(cell || (positions[0]?.join(",") ?? ""), setCell, positions.map(([x, y]): [string, string] => [`${x},${y}`, `${hexInfo(x, y).name} (${x}, ${y})`]))}</label>}
        {NAME_LAWS.has(type) && <label>{type === "PLACE_RENAMING" ? "Новое имя" : "Название постройки"}<input minLength={3} maxLength={type === "PLACE_RENAMING" ? 30 : 40} value={name} onChange={(e) => setName(e.target.value)} /></label>}
        {type === "PLACE_RENAMING" && <><label>Родительный падеж (нет кого?)<input maxLength={30} value={gen} onChange={(e) => setGen(e.target.value)} /></label>
          <label>Предложный падеж (в ком?)<input maxLength={30} value={prep} onChange={(e) => setPrep(e.target.value)} /></label></>}
        {TEXT_LAWS[type] && <label>{type === "PLACE_DESCRIPTION" ? "Описание" : "Запись"}<textarea minLength={20} maxLength={TEXT_LAWS[type]} value={text} onChange={(e) => setText(e.target.value)} /></label>}
        <button className="primary" disabled={busy}>Внести в Книгу Судеб</button>
      </form>
    </details>
  );
}

/** Masters' decisions in force (open conflicts, markets) and city events after violations, with the players' say. */
function CityAffairs({ world, hero, myKey, busy, act }: { world: WorldState; hero: Hero | null; myKey: string; busy: boolean; act: (op: string, extra?: Record<string, unknown>) => void }) {
  const cases = [...(world.cases ?? [])].reverse();
  const conflicts = PLACES.flatMap((p) => openConflicts(world, p.id).map((c) => `${p.name}: открытый конфликт с народом «${peopleName(c.side)}» с ${date(c.since)}`));
  const races = ["ELF", "DWARF", "HUMAN", "HALFLING", "ORC", "GOBLIN"];
  const CODE: Record<string, string> = { home: "Р", open: "С", neutral: "Н", black: "Ч" };
  const proposals = [...(world.proposals ?? [])].reverse().slice(0, 6);
  const orders = PLACES.flatMap((p) => openOrders(world, p.id).map((o) => `${p.name}: ${o.reason}`));
  const log = [...(world.ruleLog ?? [])].reverse().slice(0, 15);
  const SOURCE: Record<string, string> = { decision: "решение", quest: "задание", vote: "собрание", contract: "контракт", route: "маршрут", start: "старт" };
  const count = (c: CityCase, o: string) => Object.values(c.votes).filter((v) => v === o).length;
  return (
    <>
      <h3>Городские дела</h3>
      <p className="muted small">
        Городами правят Мастера. Помощь стороне открытого конфликта с городской властью, если она прямо связана с конфликтом,
        выносится на общее городское собрание. Обычная торговля и бытовая помощь делом не считаются. Пока дело открыто, любой герой может вмешаться.
      </p>
      {conflicts.length > 0 && <ul className="plain small">{conflicts.map((d) => <li key={d}>{d}</li>)}</ul>}
      <h4>Рынки городов</h4>
      <p className="muted small">Р — родной, С — союзный, Н — нейтральный, Ч — чёрный рынок (покупка +3%, продажа −3%). Наведите на ячейку, чтобы увидеть основание.</p>
      <table className="top-table small">
        <thead><tr><th>Город</th>{races.map((r) => <th key={r}>{peopleName(r)}</th>)}</tr></thead>
        <tbody>
          {PLACES.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              {races.map((r) => {
                const m = marketMode(world, p.id, r);
                return <td key={r} title={`${MODE_NAMES[m]} · ${BASIS_NAMES[marketBasis(world, p.id, r) ?? ""] ?? "расчёт при запуске"}`}>{CODE[m]}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {proposals.length > 0 && (
        <>
          <h4>Решения Мастеров</h4>
          <ul className="plain small">
            {proposals.map((q) => (
              <li key={q.id}>
                <b>{placeName(q.place)}: {q.passed ? "принято" : "не принято"}</b> <span className="muted">(«за» {Math.round(q.share * 100)}% влияния, {date(q.at)})</span>
                <div className="muted">{q.votes.map((v) => `${PERSONS[v.person]?.name[0] ?? "Мастер"}: ${v.vote === "for" ? "за" : v.vote === "against" ? "против" : "воздержался"} — ${v.reason}`).join("; ")}</div>
              </li>
            ))}
          </ul>
        </>
      )}
      {orders.length > 0 && (
        <>
          <h4>Поручения снабжения</h4>
          <ul className="plain small">{orders.map((o) => <li key={o}>{o}</li>)}</ul>
        </>
      )}
      {log.length > 0 && (
        <details className="small">
          <summary>Журнал изменений</summary>
          <ul className="plain">{log.map((e, i) => <li key={i}><span className="muted">{date(e.t)} · {SOURCE[e.source] ?? e.source}:</span> {e.text}</li>)}</ul>
        </details>
      )}
      <h4>Дела</h4>
      {cases.length === 0 && <p className="muted small">Дел пока нет: все ведут себя подозрительно прилично.</p>}
      <ul className="plain">
        {cases.map((c) => (
          <li key={c.id}>
            <b>{placeName(c.place)}: дело героя {c.hero}</b>
            <div className="small muted">
              помощь стороне «{peopleName(c.side)}» · открыто {date(c.openedAt)} ·{" "}
              {c.state === "open" ? `собрание до ${new Date(c.endsAt).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`
                : `решено${c.byPlayers ? " собранием" : " по уставу"}: ${c.outcome === "closed" ? "дело закрыто" : c.outcome === "agreement" ? "соглашение" : "ограничение торговли"}`}
            </div>
            {c.state === "open" && (
              <ul className="plain small">
                {(["closed", "agreement", "restriction"] as const).map((o) => (
                  <li key={o}>
                    {hero && c.member !== myKey
                      ? <button disabled={busy || c.votes[myKey] !== undefined} onClick={() => act("case_vote", { caseId: c.id, choice: o })}>{RACE_TEXTS.options[o]}</button>
                      : RACE_TEXTS.options[o]} <span className="muted">({count(c, o)})</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
