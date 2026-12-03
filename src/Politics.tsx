// «Гильдии и Книга Судеб» on the World tab: guilds, their emissaries and bills (stage 3 of the The Tale port).
import { useEffect, useState } from "react";
import {
  ABILITIES, ATTRIBUTES_FOR_PARTICIPATE_IN_PVP, BILL_TYPES, CLAN_PROPERTIES, EVENTS, PRICE_CREATE_EMISSARY, TRAITS, clanLabel, clanLevel,
  emissariesMaximum, eventDays, eventPointsCost, eventPowerCost, fightersMaximum, freeQuestsMaximum, isPlaceLeader, levelUpCost, pointsGain,
  protectoratBonus, protectoratRegion, type Bill, type Clan, type Emissary,
} from "../api/_lib/politics";
import { hexInfo, MAP_W, MODIFIERS, PLACES, SPECIALIZATIONS, setWorld, type WorldState } from "../api/_lib/world";
import { hexName } from "../api/_lib/landscape";
import { gameCall, supabase } from "./supabase";

type Hero = { name: string; level: number; clanId?: string | null };
const date = (t: number) => new Date(t).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
const placeName = (id: number) => PLACES[id]?.name ?? "?";
const cities = [...PLACES].sort((a, b) => a.name.localeCompare(b.name, "ru"));

function billText(b: Bill) {
  if (b.type === "PLACE_CHANGE_MODIFIER") return `${placeName(b.place)}: специализация «${b.value === "NONE" ? "без специализации" : MODIFIERS[b.value!]?.name}»`;
  if (b.type === "ROAD_CREATE") return `Проложить дорогу ${placeName(b.place)} — ${placeName(Number(b.value))}`;
  if (b.type === "ROAD_DESTROY") return `Забросить дорогу ${placeName(b.place)} — ${placeName(Number(b.value))}`;
  if (b.type === "EXPEDITION") { const c = Number(b.value); return `Экспедиция из ${PLACES[b.place]?.forms[1] ?? "?"} к земле «${hexName(c % MAP_W, Math.floor(c / MAP_W))}»: «${b.text}»`; }
  if (b.type === "HEX_LEGEND") { const c = Number(b.value); return `Легенда земли «${hexInfo(c % MAP_W, Math.floor(c / MAP_W)).name}»${b.name ? `, новое имя «${b.name}»` : ""}: «${b.text}»`; }
  return `Летопись ${placeName(b.place)}: «${b.text}»`;
}

export default function Politics({ world, onWorld }: { world: WorldState; onWorld: (w: WorldState) => void }) {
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
      <h2>Гильдии и Книга Судеб</h2>
      <p className="muted small">
        Игроки объединяются в гильдии, гильдии отправляют в города эмиссаров, а законы для городов принимаются
        голосованием в Книге Судеб. Задания героев-участников в городе с эмиссаром их гильдии приносят эмиссару половину влияния.
        Эмиссар без влияния каждый день теряет здоровье и в конце концов гибнет.
        Мероприятия эмиссаров приносят гильдии опыт, на который она растит свои параметры, а «Переворот» делает гильдию протектором города:
        её мероприятия в связанных дорогами городах-протекторатах работают сильнее.
      </p>
      {!hero && <p className="small muted">Войдите и создайте героя, чтобы вступить в гильдию и голосовать.</p>}
      {msg && <p className="small">{msg}</p>}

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
      {hero && <BillForm busy={busy} onCreate={(o) => act("bill_create", o)} />}
      <p className="muted small">Закон голосуется 4 дня и принимается, если «за» не меньше 60% голосов. Предлагать законы можно с 5-го уровня.</p>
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
                  {cities.filter((c) => c.id !== e.place).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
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
  const [name, setName] = useState(""), [gender, setGender] = useState("m"), [place, setPlace] = useState(cities[0].id);
  if (count >= max) return <p className="small muted">У гильдии уже {count} эмиссара, это предел.</p>;
  return (
    <details>
      <summary className="small">Нанять эмиссара ({PRICE_CREATE_EMISSARY} очков действий, у гильдии {Math.floor(points)})</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onCreate({ name, gender, placeId: place }); }}>
        <label>Имя<input required minLength={3} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Пол<select value={gender} onChange={(e) => setGender(e.target.value)}><option value="m">мужской</option><option value="f">женский</option></select></label>
        <label>Город<select value={place} onChange={(e) => setPlace(Number(e.target.value))}>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <button className="primary" disabled={busy || points < PRICE_CREATE_EMISSARY}>Нанять</button>
      </form>
    </details>
  );
}

function BillForm({ busy, onCreate }: { busy: boolean; onCreate: (o: Record<string, unknown>) => void }) {
  const [type, setType] = useState("PLACE_CHANGE_MODIFIER"), [place, setPlace] = useState(cities[0].id);
  const [mod, setMod] = useState("NONE"), [other, setOther] = useState(cities[1].id), [text, setText] = useState("");
  const value = type === "PLACE_CHANGE_MODIFIER" ? mod : type === "PLACE_CHRONICLE" ? undefined : other;
  return (
    <details>
      <summary className="small">Предложить закон</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onCreate({ type, placeId: place, value, text: type === "PLACE_CHRONICLE" ? text : undefined }); }}>
        <label>Закон<select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(BILL_TYPES).filter(([k]) => k !== "EXPEDITION" && k !== "HEX_LEGEND").map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Город<select value={place} onChange={(e) => setPlace(Number(e.target.value))}>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        {type === "PLACE_CHANGE_MODIFIER" && (
          <label>Специализация<select value={mod} onChange={(e) => setMod(e.target.value)}>
            <option value="NONE">без специализации</option>
            {SPECIALIZATIONS.map((s) => <option key={s} value={s}>{MODIFIERS[s].name}</option>)}
          </select></label>
        )}
        {(type === "ROAD_CREATE" || type === "ROAD_DESTROY") && (
          <label>Второй город<select value={other} onChange={(e) => setOther(Number(e.target.value))}>{cities.filter((c) => c.id !== place).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        )}
        {type === "PLACE_CHRONICLE" && <label>Запись<textarea minLength={20} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>}
        <button className="primary" disabled={busy}>Внести в Книгу Судеб</button>
      </form>
    </details>
  );
}
