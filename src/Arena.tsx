import { EntityLink } from "./EntityLink";
import { RACE_INFO } from "../api/_lib/setting";
// «Арена»: PvP duels 1×1 (The Tale game/pvp). The battle runs on the server (api/_lib/arena.ts);
// this page polls /api/arena and lets the Keeper spend energy on Лёд / Кровь / Пламя.
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { PVP_ABILITIES, type ArenaView, type BattleView, type FighterView, type PvpAbility } from "../api/_lib/arena";
import { ABILITIES } from "../api/_lib/engine";
import { arenaCall, gameCall, supabase } from "./supabase";
import { Chapter } from "./ui/Ornament";

function raceLink(name: string) {
  const race = Object.entries(RACE_INFO).find(([, row]) => row.one.includes(name));
  return race ? <EntityLink kind="races" id={race[0]}>{name}</EntityLink> : name;
}

const time = (t: number) => new Date(t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
const pct = (x: number) => `${Math.round(x * 100)}%`;

function Meter({ label, value, max, kind, text }: { label: string; value: number; max: number; kind: string; text?: string }) {
  const w = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className="bar">
      <div className="bar-top"><span>{label}</span><span>{text ?? `${Math.round(value)} / ${Math.round(max)}`}</span></div>
      <div className="bar-track"><div className={`bar-fill ${kind}`} style={{ width: `${w}%` }} /></div>
    </div>
  );
}

function Advantage({ value }: { value: number }) {
  // −1 … +1, centre is even
  const left = value < 0 ? 50 + value * 50 : 50, width = Math.abs(value) * 50;
  return (
    <div className="bar">
      <div className="bar-top"><span>Преимущество</span><span>{value > 0 ? "+" : ""}{Math.round(value * 100)}%</span></div>
      <div className="bar-track adv"><div className={`bar-fill ${value >= 0 ? "exp" : "foe"}`} style={{ marginLeft: `${left}%`, width: `${width}%` }} /></div>
    </div>
  );
}

function FighterCard({ f, mine }: { f: FighterView; mine: boolean }) {
  const abs = Object.entries(f.abilities).filter(([id]) => id !== "HIT").map(([id, l]) => `${ABILITIES[id]?.name ?? id} ${l}`);
  return (
    <div className={`arena-fighter${mine ? " mine" : ""}`}>
      <h3>{f.bot ? f.name : <EntityLink kind="hero" id={f.name} />}{mine && <span className="muted small"> · твой герой</span>}</h3>
      <p className="muted small">{raceLink(f.raceName)}, {f.level}-й уровень · сила снаряжения {f.gear}{f.companion ? ` · спутник: ${f.companion.name}` : ""}</p>
      <Meter label="Здоровье" value={f.hp} max={f.maxHp} kind={mine ? "hp" : "foe"} />
      <Meter label="Энергия" value={f.pvp.energy} max={Math.max(100, f.pvp.energy)} kind="energy" text={`${f.pvp.energy} (+${f.pvp.speed} за ход)`} />
      <Meter label="Эффективность" value={f.pvp.effectiveness} max={Math.max(300, f.pvp.effectiveness)} kind="exp" text={String(Math.round(f.pvp.effectiveness))} />
      <Advantage value={f.pvp.advantage} />
      {abs.length > 0 && <p className="small muted">Способности: {abs.join(", ")}</p>}
    </div>
  );
}

function Battle({ b, busy, act }: { b: BattleView; busy: boolean; act: (op: string, extra?: Record<string, unknown>) => void }) {
  const [text, setText] = useState("");
  const me = b.me === 1 ? b.b : b.a, enemy = b.me === 1 ? b.a : b.b;
  const done = b.state === "done";
  const result = !done ? null : b.winner === -1 ? "Ничья" : b.winner === b.me ? "Победа!" : "Поражение";
  return (
    <div className="arena-battle">
      {!b.rated && <p className="note small">Этот бой не попадёт в статистику и рейтинг: в рейтинг идут только бои двух игроков, чьи уровни отличаются не больше чем на 4.</p>}
      {result && <p className={`arena-result ${b.winner === b.me ? "win" : b.winner === -1 ? "draw" : "loss"}`}>{result}</p>}
      <div className="arena-pair">
        <FighterCard f={me} mine />
        <div className="arena-vs" aria-hidden>⚔</div>
        <FighterCard f={enemy} mine={false} />
      </div>
      {!done && (
        <div className="arena-abilities">
          {(Object.keys(PVP_ABILITIES) as PvpAbility[]).map((k) => (
            <button key={k} className="primary" disabled={busy || me.pvp.energy <= 0} title={PVP_ABILITIES[k].desc} onClick={() => act("ability", { ability: k })}>
              {PVP_ABILITIES[k].name} <span className="small">· успех {pct(me.chances[k])}</span>
            </button>
          ))}
          <p className="muted small">Способность тратит всю накопленную энергию. {PVP_ABILITIES.ice.desc} {PVP_ABILITIES.blood.desc} {PVP_ABILITIES.flame.desc}</p>
        </div>
      )}
      <form className="arena-say" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { act("say", { text }); setText(""); } }}>
        <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder="Крикнуть сопернику…" />
        <button disabled={busy || !text.trim()}>Сказать</button>
      </form>
      <ul className="diary arena-log">
        {[...b.log].reverse().map((l, i) => (
          <li key={i} className={l.side === undefined ? "k-level" : l.side === b.me ? "k-fight" : "k-death"}><time>{time(l.t)}</time><span>{l.text}</span></li>
        ))}
      </ul>
    </div>
  );
}

export default function Arena() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [arena, setArena] = useState<ArenaView | null>(null);
  const [hasHero, setHasHero] = useState(true);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const levelRef = useRef(0);

  useEffect(() => { supabase.auth.getSession().then(({ data }) => setSession(data.session)); }, []);
  useEffect(() => {
    if (!session) return;
    // the game call also hands the hero the results of finished duels
    gameCall("state").then((r) => { setHasHero(!!r.hero); levelRef.current = r.hero?.level ?? 0; }).catch(() => {});
  }, [session]);

  async function load(op = "info", extra: Record<string, unknown> = {}) {
    try {
      const r = await arenaCall(op, { level: levelRef.current, ...extra });
      setArena(r.arena);
      if (op !== "info") setMsg(r.actionError || "");
    } catch (x) { setMsg((x as Error).message); }
  }
  async function act(op: string, extra: Record<string, unknown> = {}) {
    setBusy(true); await load(op, extra); setBusy(false);
  }
  const fighting = arena?.myBattle?.state === "running";
  useEffect(() => {
    if (!session) return;
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, fighting ? 5000 : 20000);
    return () => clearInterval(id);
  }, [session, fighting]);

  const myReq = arena?.requests.find((r) => r.mine);
  return (
    <section className="card narrow wide arena">
      <Chapter num={8} kicker="Песок и янтарь" title="Арена"
        lead="Здесь герои сходятся один на один, а Хранители помогают им силой духа. Бой идёт сам, ход каждые 10 секунд." />
      {session === null && <p className="muted">Войди, чтобы вызвать героя на арену.</p>}
      {session && !arena && !msg && <p className="muted">Загрузка…</p>}
      {msg && <p className="err">{msg}</p>}
      {session && arena && (
        <>
          {arena.myBattle ? (
            <>
              <Battle b={arena.myBattle} busy={busy} act={act} />
              {arena.myBattle.state === "done" && <p><button onClick={() => act("call")} disabled={busy}>Вызвать на арену снова</button></p>}
            </>
          ) : (
            <div className="arena-actions">
              {!hasHero ? <p className="muted">Сначала создай героя на вкладке «Герой».</p> : myReq ? (
                <p>Вызов брошен в {time(myReq.at)}. Ждём, кто примет его (вызов висит 30 минут).{" "}
                  <button onClick={() => act("leave")} disabled={busy}>Отозвать вызов</button></p>
              ) : (
                <p className="seg wrap">
                  <button className="primary" onClick={() => act("call")} disabled={busy}>Вызвать на арену</button>
                  <button onClick={() => act("bot")} disabled={busy}>Бой с янтарным двойником</button>
                </p>
              )}
              <p className="muted small">
                Бой с двойником начинается сразу: арена создаёт героя твоего уровня со случайными способностями, снаряжением и спутником.
                Такие бои не идут в рейтинг. Бой на арене не тратит здоровье героя, его путь продолжается как обычно.
              </p>
            </div>
          )}

          <h3>Вызовы</h3>
          {arena.requests.filter((r) => !r.mine).length === 0 ? <p className="muted small">Сейчас никто не ждёт соперника.</p> : (
            <table className="top-table">
              <thead><tr><th>Герой</th><th>Раса</th><th>Ур.</th><th></th></tr></thead>
              <tbody>
                {arena.requests.filter((r) => !r.mine).map((r) => (
                  <tr key={r.id}>
                    <td><EntityLink kind="hero" id={r.name} />{r.rated && <span className="muted small"> · в рейтинг</span>}</td><td>{raceLink(r.race)}</td><td>{r.level}</td>
                    <td><button onClick={() => act("accept", { id: r.id })} disabled={busy || fighting || !hasHero}>Принять</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {arena.battles.length > 0 && (
            <>
              <h3>Идут бои</h3>
              <ul className="arena-list">
                {arena.battles.map((b) => (
                  <li key={b.id}>{b.a.bot ? b.a.name : <EntityLink kind="hero" id={b.a.name} />} ({b.a.level}) — {b.b.bot ? b.b.name : <EntityLink kind="hero" id={b.b.name} />} ({b.b.level}), ход {b.turn}: здоровье {pct(b.a.hp / b.a.maxHp)} и {pct(b.b.hp / b.b.maxHp)}</li>
                ))}
              </ul>
            </>
          )}

          <h3>Рейтинг арены</h3>
          {arena.me && <p className="small">Твой герой: боёв {arena.me.battles}, побед {arena.me.wins}, ничьих {arena.me.draws}.</p>}
          {arena.top.length === 0 ? <p className="muted small">Рейтинговых боёв пока не было.</p> : (
            <table className="top-table">
              <thead><tr><th>#</th><th>Герой</th><th>Ур.</th><th>Боёв</th><th>Побед</th><th>Доля побед</th></tr></thead>
              <tbody>
                {arena.top.map((s, i) => (
                  <tr key={i} className={s.mine ? "mine" : ""}>
                    <td className="muted">{i + 1}</td><td><EntityLink kind="hero" id={s.name} /></td><td>{s.level}</td><td>{s.battles}</td><td>{s.wins}</td>
                    <td className="hl">{s.battles >= arena.minBattles ? pct(s.wins / s.battles) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted small">Доля побед считается после {arena.minBattles} рейтинговых боёв.</p>

          {arena.recent.length > 0 && (
            <>
              <h3>Недавние бои</h3>
              <ul className="arena-list">
                {arena.recent.slice(0, 10).map((r, i) => (
                  <li key={i}><time className="muted">{time(r.t)}</time> {r.winner === 0 ? <b>{r.a}</b> : r.a} — {r.winner === 1 ? <b>{r.b}</b> : r.b}
                    {r.winner === -1 ? ", ничья" : ""}{r.rated ? "" : <span className="muted small"> · вне рейтинга</span>}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
