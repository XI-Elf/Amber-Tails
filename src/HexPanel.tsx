// One hex of the world map: everything the world knows about it, and tickets to the Book of Fates about it
// (an expedition into an unknown hex, or a name and legend for a known one).
import { useState } from "react";
import { EXPEDITION_MAX_CELLS, EXPEDITION_REACH } from "../api/_lib/landscape";
import { hexInfo, hexLabel, PLACES, setWorld, type WorldState } from "../api/_lib/world";
import { gameCall } from "./supabase";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const date = (t: number) => new Date(t).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const cities = [...PLACES].sort((a, b) => a.name.localeCompare(b.name, "ru"));

export default function HexPanel({ cell, ver, signedIn, onWorld }: {
  cell: [number, number]; ver: number; signedIn: boolean; onWorld: () => void;
}) {
  const info = hexInfo(cell[0], cell[1]);
  void ver;
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const nearest = PLACES.reduce((a, b) => (Math.hypot(a.x - cell[0], a.y - cell[1]) <= Math.hypot(b.x - cell[0], b.y - cell[1]) ? a : b)).id;
  const [from, setFrom] = useState(nearest), [text, setText] = useState(""), [name, setName] = useState("");

  async function ticket(type: string) {
    setBusy(true); setMsg("");
    try {
      const r = await gameCall("politics", { op: "bill_create", type, placeId: type === "EXPEDITION" ? from : info.owner ?? info.developer ?? nearest,
        value: info.index, text, name: type === "HEX_LEGEND" ? name : undefined });
      if (r.world) { setWorld(r.world); onWorld(); }
      setMsg(r.actionError || "Заявка внесена в Книгу Судеб. Голосование идёт четыре дня.");
      if (!r.actionError) { setText(""); setName(""); }
    } catch (x) { setMsg((x as Error).message); }
    setBusy(false);
  }

  const rec = info.record;
  return (
    <div className="city hex">
      <h3>{info.known ? hexLabel(info) : "Неизведанная земля"} <span className="muted small">{info.name ? `гекс ${info.x}:${info.y}` : "без имени"}</span></h3>
      <p className="small">{info.desc}</p>
      {info.known ? (
        <table className="attrs"><tbody>
          <tr><td>местность</td><td>{info.terrainName}{info.terrain !== info.wild ? ` (раньше: ${info.wildName})` : ""}</td></tr>
          {info.region && <tr><td>край</td><td>{info.region}</td></tr>}
          {info.river && <tr><td>река</td><td>{info.river}</td></tr>}
          <tr><td>владения</td><td>{info.owner !== undefined ? PLACES[info.owner].name : "ничьи"}</td></tr>
          {info.development > 0 && <tr><td>освоенность</td><td>{info.development}%{info.developer !== undefined ? `, осваивает ${PLACES[info.developer].name}` : ""}</td></tr>}
          {info.roads.length > 0 && <tr><td>дороги</td><td>{info.roads.join(", ")}</td></tr>}
          {info.building && <tr><td>постройка</td><td>«{info.building.name}», Мастер {info.building.personName} из {PLACES[info.building.place].forms[1]}</td></tr>}
          <tr><td>безопасность пути</td><td>{pct(info.safety)}</td></tr>
          <tr><td>скорость пути</td><td>{pct(info.transport)}</td></tr>
          {rec?.by !== undefined && <tr><td>открыта</td><td>{rec.bill ? "экспедицией" : "героями"} {PLACES[rec.by].forms[1]}{rec.at ? `, ${date(rec.at)}` : ""}</td></tr>}
          {rec?.by === undefined && <tr><td>открыта</td><td>известна с начала времён</td></tr>}
        </tbody></table>
      ) : (
        <p className="small muted">{info.reach !== undefined ? `До края известного мира: ${info.reach}.` : ""} Граница продвигается раз в неделю в зависимости от влияния гильдий. Сюда также может добраться экспедиция, которую одобрит Книга Судеб.</p>
      )}
      {rec?.legend && <blockquote className="small legend">«{rec.legend}» <span className="muted">— {rec.author}{rec.legendAt ? `, ${date(rec.legendAt)}` : ""}</span></blockquote>}

      {!signedIn ? <p className="small muted">Войдите, чтобы подавать заявки в Книгу Судеб.</p> : !info.known ? (
        info.reach !== undefined && info.reach <= EXPEDITION_REACH ? (
          <details>
            <summary className="small">Снарядить экспедицию сюда</summary>
            <form className="form" onSubmit={(e) => { e.preventDefault(); ticket("EXPEDITION"); }}>
              <p className="small muted">Заявка уходит в Книгу Судеб. Если за неё проголосуют, экспедиция откроет путь от края известного мира до этой земли (не больше {EXPEDITION_MAX_CELLS} земель), а ваш текст останется на ней легендой.</p>
              <label>Откуда<select value={from} onChange={(e) => setFrom(Number(e.target.value))}>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Зачем идти<textarea minLength={20} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Что надеются найти, кто снаряжает, о чём шепчутся в тавернах…" /></label>
              <button className="primary" disabled={busy}>Внести в Книгу Судеб</button>
            </form>
          </details>
        ) : <p className="small muted">Сюда экспедиция пока не дойдёт: нужно не дальше {EXPEDITION_REACH} земель от края известного мира.</p>
      ) : info.city === undefined && (
        <details>
          <summary className="small">Дать этой земле имя и легенду</summary>
          <form className="form" onSubmit={(e) => { e.preventDefault(); ticket("HEX_LEGEND"); }}>
            <p className="small muted">Можно писать по мотивам заданий героя или наперекор им. Если Книга Судеб примет заявку, имя появится на земле, а легенда в её сведениях и в летописи мира.</p>
            <label>Новое имя (необязательно)<input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={info.name || "у этой земли пока нет имени"} /></label>
            <label>Легенда<textarea minLength={20} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button className="primary" disabled={busy}>Внести в Книгу Судеб</button>
          </form>
        </details>
      )}
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
