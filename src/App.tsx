import { useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { gameCall, signUp, supabase } from "./supabase";
import {
  expToNext, gearPower, heroAttack, heroDefense, HELP_COST, MAX_ENERGY, SLOTS,
  type DiaryEntry, type HeroState,
} from "../api/_lib/engine";
import Lore from "./Lore";

type Tab = "hero" | "mobs" | "artifacts" | "companions" | "top" | "about";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  const [tab, setTab] = useState<Tab>("hero");

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="gem" aria-hidden>◆</span>
          <div>
            <h1>Янтарные сказки</h1>
            <p>игра, в которой герой живёт сам</p>
          </div>
        </div>
        <nav className="tabs">
          {([
            ["hero", "Герой"], ["mobs", "Бестиарий"], ["artifacts", "Артефакты"],
            ["companions", "Спутники"], ["top", "Рейтинг"], ["about", "О проекте"],
          ] as [Tab, string][]).map(([k, l]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
          ))}
          {session && <button className="ghost" onClick={() => supabase.auth.signOut()}>Выйти</button>}
        </nav>
      </header>
      <main>
        {tab === "hero" && (!ready ? <p className="muted">Загрузка…</p> : session ? <Game /> : <Auth />)}
        {tab === "mobs" && <Lore kind="mobs" />}
        {tab === "artifacts" && <Lore kind="artifacts" />}
        {tab === "companions" && <Lore kind="companions" />}
        {tab === "top" && <Top />}
        {tab === "about" && <About />}
      </main>
      <footer className="foot">
        Мир, монстры и артефакты основаны на открытых данных игры «Сказка» (the-tale.org), BSD-3-Clause.{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); setTab("about"); }}>Подробнее</a>
      </footer>
    </div>
  );
}

function Auth() {
  const [mode, setMode] = useState<"in" | "up">("up");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      if (mode === "up") await signUp(email, password);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message === "Invalid login credentials" ? "Неверный email или пароль" : error.message);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="card narrow">
      <h2>{mode === "up" ? "Создать аккаунт" : "Войти"}</h2>
      <p className="muted">Герой живёт на сервере: прогресс идёт, даже когда вкладка закрыта.</p>
      <form onSubmit={submit} className="form">
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label>Пароль<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "up" ? "new-password" : "current-password"} /></label>
        {err && <p className="err">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? "…" : mode === "up" ? "Начать" : "Войти"}</button>
      </form>
      <button className="link" onClick={() => setMode(mode === "up" ? "in" : "up")}>
        {mode === "up" ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Создать"}
      </button>
    </section>
  );
}

function Game() {
  const [hero, setHero] = useState<HeroState | null | undefined>(undefined);
  const [lastTick, setLastTick] = useState(0);
  const [tickSec, setTickSec] = useState(15);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);

  async function call(action: string, extra?: Record<string, unknown>) {
    try {
      const r = await gameCall(action, extra);
      setErr(r.actionError || "");
      setHero(r.hero);
      if (r.hero) { setLastTick(r.lastTick); setTickSec(r.tickSec); skew.current = r.serverTime - Date.now(); }
    } catch (x) { setErr((x as Error).message); }
  }
  useEffect(() => { call("state"); }, []);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const serverNow = now + skew.current;
  const nextIn = hero ? Math.max(0, Math.ceil((lastTick + tickSec * 1000 - serverNow) / 1000)) : 0;
  useEffect(() => {
    if (hero && nextIn === 0) { const id = setTimeout(() => call("state"), 800); return () => clearTimeout(id); }
  }, [hero, nextIn]);

  if (hero === undefined) return <p className="muted">Ищем вашего героя… {err && <span className="err">{err}</span>}</p>;
  if (hero === null) return <CreateHero onCreate={(name, gender) => call("create", { name, gender })} err={err} />;

  const h = hero;
  return (
    <div className="grid">
      <section className="card hero">
        <div className="hero-head">
          <div className="avatar">{h.name.slice(0, 1).toUpperCase()}</div>
          <div>
            <h2>{h.name}</h2>
            <p className="muted">{h.level}-й уровень · {h.gender === "f" ? "героиня" : "герой"} · {modeLabel(h)}</p>
          </div>
        </div>
        <Bar label="Здоровье" value={h.hp} max={h.maxHp} kind="hp" />
        <Bar label="Опыт" value={h.exp} max={expToNext(h.level)} kind="exp" />
        <Bar label="Янтарная сила" value={Math.floor(h.energy)} max={MAX_ENERGY} kind="energy" />
        <dl className="stats">
          <div><dt>Золото</dt><dd>{h.gold}</dd></div>
          <div><dt>Зелья</dt><dd>{h.potions}</dd></div>
          <div><dt>Атака</dt><dd>{heroAttack(h)}</dd></div>
          <div><dt>Защита</dt><dd>{heroDefense(h)}</dd></div>
          <div><dt>Победы</dt><dd>{h.stats.kills}</dd></div>
          <div><dt>Задания</dt><dd>{h.stats.quests}</dd></div>
          <div><dt>Смерти</dt><dd>{h.stats.deaths}</dd></div>
          <div><dt>Сила снаряжения</dt><dd>{gearPower(h)}</dd></div>
        </dl>
        <button className="primary bless" disabled={h.energy < HELP_COST} onClick={() => call("bless")}>
          Благословить <small>−{HELP_COST} силы</small>
        </button>
        <p className="muted small">{blessHint(h)}</p>
        {err && <p className="err">{err}</p>}
      </section>

      <section className="card now">
        <h3>Сейчас</h3>
        <Activity h={h} />
        <p className="muted small">Следующий ход через {nextIn} с</p>
        <h3>Дневник</h3>
        <Diary entries={h.diary} />
      </section>

      <section className="card gear">
        <h3>Снаряжение</h3>
        <ul className="slots">
          {SLOTS.map((s, i) => (
            <li key={s}><span className="muted">{s}</span><span>{h.equipment[i] ? `${h.equipment[i]!.name} · ${h.equipment[i]!.power}` : "—"}</span></li>
          ))}
        </ul>
        <h3>Сумка <span className="muted small">{h.inventory.length}/{h.invCap}</span></h3>
        {h.inventory.length === 0 ? <p className="muted small">Пусто</p> : (
          <ul className="bag">{h.inventory.map((it, i) => <li key={i}>{it.name} <span className="muted">{it.price} зол.</span></li>)}</ul>
        )}
      </section>
    </div>
  );
}

function modeLabel(h: HeroState) {
  switch (h.mode) {
    case "town": return `в городе ${h.town}`;
    case "travel": return "в пути";
    case "fight": return "в бою";
    case "return": return "возвращается в город";
    case "dead": return "ждёт воскрешения";
  }
}
function blessHint(h: HeroState) {
  if (h.mode === "dead") return "Благословение вернёт героя к жизни.";
  if (h.mode === "fight") return "Благословение обрушит на врага янтарный луч.";
  if (h.hp < h.maxHp) return "Благословение исцелит раны.";
  return "Благословение принесёт немного золота.";
}

function Activity({ h }: { h: HeroState }) {
  if (h.mode === "fight" && h.monster) {
    return (
      <div className="activity">
        <p><b>{h.monster.name}</b> <span className="muted">{h.monster.type}, ур. {h.monster.level}</span></p>
        <Bar label="Здоровье врага" value={h.monster.hp} max={h.monster.maxHp} kind="foe" />
      </div>
    );
  }
  if (h.mode === "travel" && h.quest) {
    return (
      <div className="activity">
        <p>Задание: <b>{h.quest.title}</b></p>
        <Bar label="Путь" value={h.quest.progress} max={h.quest.length} kind="exp" />
      </div>
    );
  }
  if (h.mode === "dead") return <p className="activity">Душа героя отдыхает. Осталось ходов: {h.modeTicks}.</p>;
  if (h.mode === "return") return <p className="activity">Дорога к городу. Осталось ходов: {h.modeTicks}.</p>;
  return <p className="activity">Отдых, торговля и сборы в городе {h.town}.</p>;
}

function Bar({ label, value, max, kind }: { label: string; value: number; max: number; kind: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className="bar">
      <div className="bar-top"><span>{label}</span><span>{Math.round(value)} / {max}</span></div>
      <div className="bar-track"><div className={`bar-fill ${kind}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function Diary({ entries }: { entries: DiaryEntry[] }) {
  const list = useMemo(() => [...entries].reverse(), [entries]);
  return (
    <ol className="diary">
      {list.map((d, i) => (
        <li key={`${d.t}-${i}`} className={`k-${d.kind}`}>
          <time>{new Date(d.t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</time>
          <span>{d.text}</span>
        </li>
      ))}
    </ol>
  );
}

function CreateHero({ onCreate, err }: { onCreate: (name: string, gender: "m" | "f") => void; err: string }) {
  const [name, setName] = useState("");
  const [gender, setGender] = useState<"m" | "f">("m");
  return (
    <section className="card narrow">
      <h2>Новый герой</h2>
      <p className="muted">Вы — Янтарный дух. Герой будет странствовать сам, а вы сможете иногда его благословлять.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onCreate(name, gender); }}>
        <label>Имя<input required minLength={2} maxLength={24} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="seg">
          <button type="button" className={gender === "m" ? "on" : ""} onClick={() => setGender("m")}>Герой</button>
          <button type="button" className={gender === "f" ? "on" : ""} onClick={() => setGender("f")}>Героиня</button>
        </div>
        {err && <p className="err">{err}</p>}
        <button className="primary">Отправить в мир</button>
      </form>
    </section>
  );
}

function Top() {
  const [rows, setRows] = useState<{ name: string; level: number }[] | null>(null);
  useEffect(() => { supabase.rpc("leaderboard", { p_limit: 50 }).then(({ data }) => setRows(data || [])); }, []);
  return (
    <section className="card narrow">
      <h2>Рейтинг героев</h2>
      {!rows ? <p className="muted">Загрузка…</p> : rows.length === 0 ? <p className="muted">Пока никого.</p> : (
        <ol className="top">{rows.map((r, i) => <li key={i}><span>{r.name}</span><b>{r.level}</b></li>)}</ol>
      )}
    </section>
  );
}

function About() {
  return (
    <section className="card narrow prose">
      <h2>О проекте</h2>
      <p>«Янтарные сказки» — браузерная ZPG (zero player game): герой действует сам, а игрок лишь изредка вмешивается.</p>
      <h3>Источники и лицензия</h3>
      <p>
        Механики вдохновлены игрой «Сказка» (<a href="https://the-tale.org" target="_blank" rel="noreferrer">the-tale.org</a>).
        Данные о монстрах, артефактах и спутниках, включая тексты описаний, взяты из открытого репозитория{" "}
        <a href="https://github.com/the-tale/the-tale" target="_blank" rel="noreferrer">github.com/the-tale/the-tale</a> (каталог docs/lore)
        и распространяются на условиях лицензии BSD-3-Clause.
      </p>
      <pre className="license">{`Copyright (c) 2012, Yaletski Aliaksei
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`}</pre>
      <p className="muted small">«Янтарные сказки» — независимый проект и не связан с авторами «Сказки».</p>
    </section>
  );
}
