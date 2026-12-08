import { EntityLink } from "./EntityLink";
// «Влияние»: the influence journal (The Tale: politic_power/history.html) — who changed whose power, how and when.
import { useEffect, useState } from "react";
import { IMPACT_KIND_NAMES, PERSONS, PLACES, placeForm, type WorldState } from "../api/_lib/world";
import { supabase } from "./supabase";

export interface ImpactRow {
  id: number; t: number; turn: number; kind: number; hero: string; targetType: number; target: number;
  amount: number; requested: number; source: string; me?: boolean;
}
export interface Circle { circle: { name: string; amount: number; me?: boolean }[]; positive: number; negative: number; mine?: number }

async function authHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
  } catch { return {}; }
}
export async function fetchInfluence(params: Record<string, string>) {
  const r = await fetch("/api/influence?" + new URLSearchParams(params), { headers: await authHeaders() });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Журнал влияния недоступен");
  return d;
}
/** Inner circles of all Masters (The Tale: 3 heroes with the largest impact from among those who hold the Master dear). */
export function useCircles(ver: number) {
  const [circles, setCircles] = useState<Record<number, Circle>>({});
  useEffect(() => { fetchInfluence({ circles: "1" }).then((d) => setCircles(d.circles ?? {})).catch(() => {}); }, [ver]);
  return circles;
}

const SOURCE: Record<string, string> = { partner: "через партнёра", concurrent: "через конкурента", card: "карта" };
const signed = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toLocaleString("ru-RU");
const when = (t: number) => {
  const d = new Date(t);
  return <>{d.toLocaleDateString("ru-RU", { day: "numeric", month: "2-digit" })} <span className="nowrap">{d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</span></>;
};

export function CircleLine({ c }: { c?: Circle }) {
  if (!c || !c.circle.length) return <span className="muted">ближний круг пуст</span>;
  return <>ближний круг: {c.circle.map((m, i) => <span key={i} className={m.me ? "me" : undefined}>{i ? ", " : ""}<EntityLink kind="hero" id={m.name} /> <span className={m.amount > 0 ? "pos" : "neg"}>{signed(m.amount)}</span></span>)}
    {(c.positive + c.negative > c.circle.length) && <span className="muted"> · всего сторонников {c.positive}, противников {c.negative}</span>}
    {c.mine && c.mine > c.circle.length && <span className="muted"> · ваш герой {c.mine}-й</span>}</>;
}

function Target({ r, w }: { r: ImpactRow; w: WorldState }) {
  if (r.targetType === 2) {
    const p = PERSONS[r.target];
    return p ? <>{p.name[0]} <span className="muted">из {placeForm(p.place, 1)}</span></> : <>Мастер №{r.target}</>;
  }
  if (r.targetType === 1) return <>город {PLACES[r.target]?.name ?? `№${r.target}`}</>;
  const e = (w.emissaries ?? []).find((x) => x.id === r.target);
  return <>эмиссар {e?.name ?? `№${r.target}`}</>;
}

export default function Influence({ world, signedIn, focusPlace, ver }: { world: WorldState; signedIn: boolean; focusPlace: number | null; ver: number }) {
  const [place, setPlace] = useState("");
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState("");
  const [mine, setMine] = useState(false);
  const [rows, setRows] = useState<ImpactRow[] | null>(null);
  const [msg, setMsg] = useState("");
  const [limit, setLimit] = useState(500);
  useEffect(() => { if (focusPlace !== null) { setPlace(String(focusPlace)); setPerson(""); } }, [focusPlace]);
  useEffect(() => {
    const params: Record<string, string> = {};
    if (person) params.person = person; else if (place) params.place = place;
    if (kind) params.kind = kind;
    if (mine) params.mine = "1";
    setMsg("");
    fetchInfluence(params).then((d) => {
      if (d.available === false) { setRows([]); setMsg("Журнал влияния ещё не открыт: его таблица появится после обновления базы."); return; }
      setRows(d.impacts ?? []); setLimit(d.limit ?? 500);
    }).catch((x) => { setRows([]); setMsg((x as Error).message); });
  }, [place, person, kind, mine, ver]);

  const masters = place ? PLACES[Number(place)].persons : PERSONS.map((p) => p.id);
  return (
    <details className="card influence" open>
      <summary className="influence-summary">Влияние <span className="muted small">{rows?.length ?? 0} записей · свернуть/развернуть</span></summary>
      <p className="small">Влияние — топливо всех перемен на Уступе: от него зависят доли Мастеров, рост городов, их народы и земля вокруг. Каждое задание героя меняет влиятельность городов и Мастеров, и каждое такое изменение записывается сюда: кто, на кого, сколько и когда.</p>
      <p className="small muted">Влияние «от народа» получает каждый, кому помог или навредил герой. Если Мастер — друг или враг героя, а город — его родина, то же влияние идёт ещё и «от ближнего круга». Доля Мастера в городе — среднее его долей в обоих кругах. Со временем влияние тает: за шесть недель от него остаётся сотая часть. Сверх дневного предела на один город задания героя приносят только четверть влияния.</p>
      <div className="filters small">
        <label>город <select value={place} onChange={(e) => { setPlace(e.target.value); setPerson(""); }}>
          <option value="">все</option>
          {PLACES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>Мастер <select value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">все</option>
          {masters.map((id) => <option key={id} value={id}>{PERSONS[id].name[0]}{place ? "" : ` (${PLACES[PERSONS[id].place].name})`}</option>)}
        </select></label>
        <label>тип влияния <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">всё</option><option value="inner">ближний круг</option><option value="outer">народное</option><option value="emissary">эмиссары</option>
        </select></label>
        {signedIn && <label><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> только мой герой</label>}
      </div>
      {msg && <p className="small muted">{msg}</p>}
      {rows === null ? <p className="small muted">Загружаю…</p> : rows.length === 0 ? (!msg && <p className="small muted">Недавних изменений влияния не зарегистрировано.</p>) : (
        <div className="table-scroll influence-scroll" role="region" aria-label="Журнал влияния" tabIndex={0}>
          <table className="impacts small">
            <thead><tr><th>дата</th><th>источник</th><th>получатель</th><th className="kind-col">тип начисления</th><th>сколько</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.me ? "me" : undefined}>
                  <td className="muted">{when(r.t)}</td>
                  <td><EntityLink kind="hero" id={r.hero} />{r.me && <span className="muted"> (ваш)</span>}</td>
                  <td><Target r={r} w={world} />{SOURCE[r.source] && <span className="muted"> · {SOURCE[r.source]}</span>}
                    <div className="kind-inline muted">{IMPACT_KIND_NAMES[r.kind] ?? "?"}</div></td>
                  <td className="kind-col">{IMPACT_KIND_NAMES[r.kind] ?? "?"}</td>
                  <td className={r.amount > 1 ? "pos" : r.amount < -1 ? "neg" : undefined}
                    title={r.requested !== r.amount ? `сверх дневного предела: принесено ${signed(r.requested)}, засчитано ${signed(r.amount)}` : undefined}>
                    {signed(r.amount)}{r.requested !== r.amount && <span className="muted">*</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length >= limit && <p className="small muted">Показаны последние {limit} записей под фильтр.</p>}
        </div>
      )}
    </details>
  );
}
