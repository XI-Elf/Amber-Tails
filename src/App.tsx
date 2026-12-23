import { RACE_GROUPS, RACE_INFO, raceTitle } from "../api/_lib/setting";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { gameCall, signUp, supabase } from "./supabase";
import { pollRetryDelay, usePageVisible } from "./polling";
import { Turnstile, TURNSTILE_SITE_KEY } from "./Turnstile";
import {
  ABILITIES, ARCHETYPE_LEVEL, artifactEffect, ARTIFACT_EFFECTS, bagSize, CLASS_LEVEL, HERO_ARCHETYPES, HERO_CLASSES, heroClassOptions, pendingPick, perkLabel, cardPlayable, changeCardOptions, habitCardOptions, RISK_LEVELS, riskText, combinePlan, COMBINE_MAX, MAX_CARDS, STASH_MAX, CARDS, COLLECTION, COMPANION_ABILITIES, expToNext, gearPower, habitText,
  heroAttack, heroPower, HELP_COST, MAX_ENERGY, RACE_RELIGION, RACES, RELIGIONS, SLOTS,
  type HeroState,
} from "../api/_lib/engine";
import Knowledge from "./Knowledge";
import MainMenu from "./MainMenu";
import { EntityPage } from "./Encyclopedia";
import { EntityLink, readEntityRoute } from "./EntityLink";
import Collection from "./Collection";
import World from "./World";
import Arena from "./Arena";
import { PLACES } from "../api/_lib/world";
const placeName = (id: number) => PLACES[id]?.name ?? "город";
import { cardText } from "./cardText";
import { AwayPanel, Diary } from "./Diary";
import Account, { NewPassword } from "./Account";
import Newspaper from "./Newspaper";
import Moderation from "./Moderation";
import { Badge, Chapter, DuskScene, Icon } from "./ui/Ornament";
import { CardFan, CardGrid, GameCard } from "./ui/GameCard";

type Tab = "characters" | "fates" | "guilds" | "hero" | "world" | "arena" | "knowledge" | "collection" | "diary" | "top" | "newspaper" | "moderation" | "account" | "about";
const PRIMARY_TABS: [Tab, string][] = [
  ["hero", "К игре"], ["characters", "Персонажи"], ["world", "Мир"], ["knowledge", "Энциклопедия"],
  ["fates", "Книга Судеб"], ["newspaper", "Газета"], ["guilds", "Гильдии"],
];
const TABS: [Tab, string][] = [
  ...PRIMARY_TABS,
  ["collection", "Коллекция"],
  ["diary", "Летопись"], ["arena", "Арена"], ["top", "Рейтинг"], ["moderation", "Модерация"], ["account", "Настройки"], ["about", "Об игре"],
];

function currentTab(): Tab | "menu" {
  const name = location.hash.slice(6).split("/")[0];
  return location.hash.startsWith("#/tab/") ? TABS.find(([id]) => id === name)?.[0] ?? "menu" : "menu";
}

function setTab(tab: Tab | "menu") {
  const hash = tab === "menu" ? "#/menu" : `#/tab/${tab}`;
  if (location.hash !== hash) location.hash = hash;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [siteRole, setSiteRole] = useState("player");
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((e, s) => { setSession(s); if (e === "PASSWORD_RECOVERY") { setTab("hero"); setRecovery(true); } });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) { setSiteRole("player"); return; }
    supabase.rpc("site_role").then(({ data }) => setSiteRole(data ?? "player"));
  }, [session?.user.id]);
  const [navOpen, setNavOpen] = useState(false);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); setNavOpen(false); }, [hash]);
  const entry = recovery ? null : readEntityRoute();
  const tab = recovery ? "hero" : entry ? "entry" : currentTab();

  if (tab === "menu" && !recovery) {
    return <MainMenu ready={ready} signedIn={Boolean(session)} onOpen={setTab} />;
  }

  return (
    <div className={`app ${tab === "hero" ? "app-game" : "app-book"}`} data-section={entry ? (["hero", "profile"].includes(entry.kind) ? "characters" : "knowledge") : tab}>
      <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById("main-content")?.focus(); }}>К содержанию</a>
      <div className="painted-sky" aria-hidden="true" />
      <header className="top">
        <div className="header-tools">
          <button className="brand-link" onClick={() => setTab("menu")} aria-label="Amber Tails · Главное меню">Amber Tails</button>
          <button className="nav-toggle" type="button" aria-expanded={navOpen} aria-controls="utility-navigation" onClick={() => setNavOpen(!navOpen)}>Ещё <Icon name="account" /></button>
          {navOpen && <nav id="utility-navigation" className="utility-navigation" aria-label="Дополнительные разделы" onKeyDown={event => { if (event.key === "Escape") { setNavOpen(false); document.querySelector<HTMLButtonElement>(".nav-toggle")?.focus(); } }}>
            <button onClick={() => setTab("menu")}>Главное меню</button>
            {TABS.filter(([k]) => !PRIMARY_TABS.some(([p]) => p === k) && (k !== "moderation" || siteRole === "admin" || siteRole === "moderator")).map(([k,l]) => <button key={k} onClick={() => setTab(k)}>{l}</button>)}
            {session && <button onClick={async () => { const { error } = await supabase.auth.signOut(); if (!error) setTab("menu"); }}>Выйти</button>}
          </nav>}
        </div>
        <nav id="site-navigation" className="tabs" aria-label="Разделы игры">
          {PRIMARY_TABS.map(([k, l]) => {
            const active = tab === k || (entry && k === (["hero", "profile"].includes(entry.kind) ? "characters" : "knowledge"));
            return <button key={k} data-tab={k} className={active ? "on" : ""} aria-label={l} title={l} aria-current={active ? "page" : undefined} onClick={() => setTab(k)}>
              <span className="nav-art" aria-hidden="true" /><span className="nav-label">{l}</span>
            </button>;
          })}
        </nav>
      </header>
      <main id="main-content" tabIndex={-1}>
        {recovery && session && <NewPassword onDone={() => setRecovery(false)} />}
        {tab === "hero" && (!ready ? <p className="muted">Загрузка…</p> : session ? <Game /> : <Auth />)}
        {tab === "world" && (
          <div className="page-world">
            <div className="poster-band">
              <DuskScene palette="teal" seed={11} />
              <Chapter num={2} kicker="Атлас" title="Мир" />
            </div>
            <World />
          </div>
        )}
        {tab === "knowledge" && <Knowledge signedIn={Boolean(session)} />}
        {entry && <EntityPage key={hash} route={entry} signedIn={Boolean(session)} />}
        {tab === "characters" && <Top characters />}
        {(tab === "fates" || tab === "guilds") && <World key={tab} section={tab} />}
        {tab === "collection" && <Collection />}
        {tab === "diary" && <DiaryPage />}
        {tab === "newspaper" && <Newspaper day={hash.split("/")[3]} />}
        {tab === "moderation" && <Moderation role={siteRole} />}
        {tab === "arena" && <Arena />}

        {tab === "top" && <Top />}
        {tab === "account" && session && <Account session={session} />}
        {tab === "about" && <About />}
        {tab === "account" && !session && <Auth />}
      </main>
      <footer className="foot">
        Мир, монстры и артефакты основаны на открытых данных игры «Сказка» (the-tale.org), BSD-3-Clause.{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); setTab("about"); }}>Подробнее</a>
      </footer>
    </div>
  );
}

function DiaryPage() {
  const [hero, setHero] = useState<HeroState | null | undefined>(undefined);
  useEffect(() => { gameCall("state").then((r) => setHero(r.hero ?? null)).catch(() => setHero(null)); }, []);
  if (hero === undefined) return <section className="card"><p className="muted">Открываем летопись…</p></section>;
  if (!hero) return <section className="card"><p>Чтобы вести личную летопись, войдите в игру и создайте героя.</p></section>;
  return <section className="card diary-page"><Chapter num={5} kicker="Память пути" title="Летопись" lead="Важные события, решения и происшествия в жизни героя." /><Diary h={hero} /></section>;
}

function Auth() {
  const [mode, setMode] = useState<"in" | "up" | "reset">("up");
  const [info, setInfo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const [website, setWebsite] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setInfo("");
    if (mode === "up" && TURNSTILE_SITE_KEY && !captcha) { setErr("Пройди проверку «я не робот»"); return; }
    setBusy(true);
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
        if (error) throw new Error(error.message);
        setInfo("Если такой аккаунт есть, на почту придёт ссылка для смены пароля.");
        return;
      }
      if (mode === "up") {
        try { await signUp(email, password, captcha, website); }
        finally { setCaptchaKey((k) => k + 1); }
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message === "Invalid login credentials" ? "Неверный email или пароль" : error.message);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="spread">
    <figure className="spread-art"><DuskScene palette="amber" seed={3} /></figure>
    <section className="card">
      <Chapter num={1} kicker="Пролог" title={mode === "up" ? "Начало" : mode === "in" ? "Возвращение" : "Забытое слово"} />
      <h2 className="sr-only">{mode === "up" ? "Создать аккаунт" : mode === "in" ? "Войти" : "Восстановить пароль"}</h2>
      <p className="muted">Герой живёт на сервере: прогресс идёт, даже когда вкладка закрыта.</p>
      <form onSubmit={submit} className="form">
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        {mode !== "reset" && <label>Пароль<input type="password" required minLength={mode === "up" ? 8 : 6} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "up" ? "new-password" : "current-password"} /></label>}
        <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} />
        {mode === "up" && <Turnstile onToken={setCaptcha} resetKey={captchaKey} />}
        {err && <p className="err">{err}</p>}
        {info && <p className="ok">{info}</p>}
        <button className="primary" disabled={busy}>{busy ? "…" : mode === "up" ? "Начать" : mode === "in" ? "Войти" : "Прислать ссылку"}</button>
      </form>
      <div className="auth-links">
        <button className="link" onClick={() => { setMode(mode === "up" ? "in" : "up"); setErr(""); setInfo(""); }}>
          {mode === "up" ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Создать"}
        </button>
        {mode === "in" && <button className="link" onClick={() => { setMode("reset"); setErr(""); }}>Забыли пароль?</button>}
      </div>
    </section>
    </div>
  );
}

function Game() {
  const [sheet, setSheet] = useState("overview");
  const [hero, setHero] = useState<HeroState | null | undefined>(undefined);
  const [lastTick, setLastTick] = useState(0);
  const [tickSec, setTickSec] = useState(15);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);

  // polling: a failed refresh is retried after 2 s, 5 s, then every 15 s; nothing is polled while the tab is hidden
  const failures = useRef(0);
  const polling = useRef(false);
  const [pollKey, setPollKey] = useState(0);
  const visible = usePageVisible();

  async function call(action: string, extra?: Record<string, unknown>) {
    const poll = action === "state";
    if (poll) { if (polling.current) return; polling.current = true; }
    try {
      const r = await gameCall(action, extra);
      if (poll) failures.current = 0;
      setErr(r.actionError || "");
      setHero(r.hero);
      if (r.hero) { setLastTick(r.lastTick); setTickSec(r.tickSec); skew.current = r.serverTime - Date.now(); }
    } catch (x) {
      if (poll) failures.current++;
      setErr((x as Error).message);
    } finally {
      if (poll) { polling.current = false; setPollKey((k) => k + 1); }
    }
  }
  useEffect(() => { call("state"); }, []);
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [visible]);
  const serverNow = now + skew.current;
  const nextIn = hero ? Math.max(0, Math.ceil((lastTick + tickSec * 1000 - serverNow) / 1000)) : 0;
  useEffect(() => {
    if (!visible || hero === null) return;
    const delay = failures.current > 0 ? pollRetryDelay(failures.current) : hero && nextIn === 0 ? 800 : -1;
    if (delay < 0) return;
    const id = setTimeout(() => call("state"), delay);
    return () => clearTimeout(id);
  }, [hero, nextIn, visible, pollKey]);

  if (hero === undefined) return <p className="muted">Ищем вашего героя… {err && <span className="err">{err}</span>}</p>;
  if (hero === null) return <CreateHero onCreate={(o) => call("create", o)} err={err} />;

  const h = hero;
  return (
    <>
      <AwayPanel h={h} />
      <div className="grid game-grid">
      <section className="card portrait-sheet">
        <div className="hero-head">
          <div className="avatar" aria-hidden><img src={`/art/profile/${h.race.toLowerCase()}-${h.gender === "f" ? "f" : "m"}.webp`} alt="" /></div>
          <h2><EntityLink kind="hero" id={h.name} /></h2>
          <div className="hero-tags">
            <span className="tag amber">{h.level}-й уровень</span>
            <EntityLink className="tag" kind="races" id={h.race}>{raceName(h)}</EntityLink>
            {archetypeName(h) && <EntityLink className="tag teal" kind="titles" id={h.archetype!}>{archetypeName(h)}</EntityLink>}
            {className(h) && <EntityLink className="tag teal" kind="titles" id={h.heroClass!}>{className(h)}</EntityLink>}
          </div>
          <p className="muted">{modeLabel(h)}</p>
          <p className="muted small"><i>{habitText(h, "honor")} · {habitText(h, "peace")}</i></p>
          <p className="muted small" title="Меняется картой «свежий взгляд»">
            Риск: {RISK_LEVELS.find((r) => r[0] === h.prefs.risk)?.[1] ?? "обычный"} — {riskText(h.prefs.risk)}
          </p>
        </div>
        <div className="portrait-seal" aria-hidden="true">◇ ◇ ◇</div>
      </section>
      <section className="card hero">
        <h2 className="hero-ribbon">{h.name}</h2>
        <Bar label="Здоровье" value={h.hp} max={h.maxHp} kind="hp" big />
        <Bar label="Опыт" value={h.exp} max={expToNext(h.level)} kind="exp" />
        <Bar label="Янтарная сила" value={Math.floor(h.energy)} max={MAX_ENERGY} kind="energy" />
        <div className="stats">
          <Badge label="Атака" value={heroAttack(h)} tone="dark" />
          <Badge label="Сила" value={heroPower(h)} tone="dark" />
          <Badge label="Вещи" value={gearPower(h)} title="Сила снаряжения" />
          <Badge label="Золото" value={h.gold} tone="amber" />
          <Badge label="Победы" value={h.stats.kills} shape="hex" />
          <Badge label="Задания" value={h.stats.quests} shape="hex" />
          <Badge label="Смерти" value={h.stats.deaths} shape="hex" tone="rust" />
          <Badge label="Зелья" value={h.potions} shape="hex" tone="teal" />
        </div>
        <PickPanel h={h} onPick={(o) => call("pick", o)} />
        <button className="primary bless" disabled={h.energy < HELP_COST} onClick={() => call("bless")}>
          Благословить <small>−{HELP_COST} силы</small>
        </button>
        <p className="muted small">{blessHint(h)}</p>
        {err && <p className="err">{err}</p>}
      </section>

      <nav className="sheet-tabs" aria-label="Страницы героя">
        {[["overview", "Обзор"], ["gear", "Снаряжение"], ["chronicle", "Хроника"], ["skills", "Связи"]].map(([id, label]) => <button key={id} type="button" aria-pressed={sheet === id} aria-controls={`hero-${id}`} onClick={() => setSheet(id)}><Icon name={id === "gear" ? "collection" : id === "skills" ? "hero" : "knowledge"} />{label}</button>)}
      </nav>
      <section id="hero-overview" hidden={sheet !== "overview"} className="card now">
        <h3>Сейчас</h3>
        <Activity h={h} onChoose={(option) => call("choose", { option })} />
        <p className="muted small">Следующий ход через {nextIn} с</p>
      </section>
      <section id="hero-chronicle" hidden={sheet !== "chronicle"} className="card now"><h3>Хроника</h3><Diary h={h} /></section>

      <section id="hero-gear" hidden={sheet !== "gear"} className="card gear">
        <h3>Снаряжение</h3>
        <ul className="slots">
          {SLOTS.map((s, i) => (
            <li key={s}><span className="muted">{s}</span><span>{h.equipment[i] ? <>
              <EntityLink kind="artifacts" id={h.equipment[i]!.name} /> · {h.equipment[i]!.power}
              {artifactEffect(h.equipment[i]) && (() => { const e = ARTIFACT_EFFECTS[artifactEffect(h.equipment[i])!]; return (
                <span className={`muted small effect r${h.equipment[i]!.rarity}`} title={e?.text}> · {h.equipment[i]!.rarity === 2 ? "эпич." : "редк."}: {e?.name}</span>); })()}
            </> : "—"}</span></li>
          ))}
        </ul>
        <h3>Сумка <span className="muted small">{h.inventory.length}/{bagSize(h)}</span></h3>
        {h.inventory.length === 0 ? <p className="muted small">Пусто</p> : (
          <ul className="bag">{h.inventory.map((it, i) => <li key={i}><EntityLink kind="artifacts" id={it.name} /> <span className="muted">{it.price} зол.</span></li>)}</ul>
        )}
        <h3>Способности {h.abilityPoints > 0 && <span className="muted small">свободных очков: {h.abilityPoints}</span>}</h3>
        <Explain list items={Object.entries(h.abilities).map(([id, l]) => ({ id, label: ABILITIES[id]?.name ?? id, extra: `${l} ур.`, desc: ABILITIES[id]?.desc }))} />
        {h.abilityPoints > 0 && h.choices.length > 0 && (
          <div className="choices">
            <p className="muted small">{(h.respecPoints ?? 0) > 0
              ? `После сброса вы выбираете навыки сами. Вернувшихся очков: ${h.respecPoints}.`
              : "Подскажите герою, что изучить (иначе выберет сам):"}</p>
            {h.choices.map((id) => (
              <button key={id} title={ABILITIES[id]?.desc} onClick={() => call("learn", { ability: id })}>
                {ABILITIES[id]?.name}{h.abilities[id] ? ` → ${h.abilities[id] + 1}` : ""}
              </button>
            ))}
          </div>
        )}
      </section>

      <section id="hero-skills" hidden={sheet !== "skills"} className="card companion-sheet">
        <h3>Спутник</h3>
        {h.companion ? (
          <div>
            <p><b><EntityLink kind="companions" id={h.companion.name} /></b> <span className="muted small">{h.companion.type}</span></p>
            <Bar label="Здоровье спутника" value={h.companion.hp} max={h.companion.maxHp} kind="hp" />
            <Bar label="Слаженность" value={Math.floor(h.companion.coherence)} max={100} kind="energy" />
            <Explain items={h.companion.abilities.map((a) => ({ id: a, label: a, desc: COMPANION_ABILITIES[a]?.desc }))} />
          </div>
        ) : <p className="muted small">Спутника пока нет. Он может прибиться в пути или прийти по карте.</p>}
      </section>

      <section className="card hand">
        <HandOfCards h={h} call={call} />
      </section>

      <section className="card">
        <h3>Коллекция <span className="muted small">{h.collection.length} / {COLLECTION.length}</span></h3>
        {h.collection.length === 0 ? <p className="muted small">Герой находит страницы книг в пути.</p> : (
          <ul className="bag">{[...h.collection].reverse().slice(0, 12).map((i) => <li key={i}>{COLLECTION[i][2]} <span className="muted">· {COLLECTION[i][0]}</span></li>)}</ul>
        )}
      </section>
    </div></>
  );
}

/** The Keeper's hand: play a card, or pick several and combine them (The Tale «превращение карт»). */
function HandOfCards({ h, call }: { h: HeroState; call: (action: string, extra?: Record<string, unknown>) => Promise<void> }) {
  const [merging, setMerging] = useState(false);
  // picked cards as [position in the hand, card id]: a new card drawn meanwhile keeps the choice, a played one drops it
  const [pickedRaw, setPicked] = useState<[number, number][]>([]);
  const [busy, setBusy] = useState(false);
  const picked = pickedRaw.filter(([i, id]) => h.cards[i] === id).map(([i]) => i);
  const plan = picked.length ? combinePlan(h, picked) : null;
  const toggle = (i: number) => setPicked(() => picked.includes(i) ? picked.filter((x) => x !== i).map((x) => [x, h.cards[x]])
    : picked.length >= COMBINE_MAX ? picked.map((x) => [x, h.cards[x]]) : [...picked, i].map((x) => [x, h.cards[x]]));
  const stop = () => { setMerging(false); setPicked([]); };
  const Cards = merging ? CardGrid : CardFan;
  async function combine() {
    setBusy(true);
    await call("combine", { indices: picked });
    setBusy(false); setPicked([]);
  }
  return (
    <>
      <div className="hand-head">
        <h3>Карты Хранителя <span className="muted small">{h.cards.length} / {MAX_CARDS}</span></h3>
        {!!h.cardStash?.length && <p className="muted small">Сховище {h.cardStash.length} / {STASH_MAX}: карты ждут места в руке ({[...new Set(h.cardStash.map((c) => CARDS[c.id].title))].slice(0, 6).join(", ")}{new Set(h.cardStash.map((c) => c.id)).size > 6 ? "…" : ""}).</p>}
        {h.cards.length > 0 && (
          <button className={`linkish${merging ? " on" : ""}`} aria-pressed={merging} onClick={() => merging ? stop() : setMerging(true)}>
            {merging ? "Готово" : "Превратить карты"}
          </button>
        )}
      </div>
      {merging && (
        <>
          <p className="small combine-help">Отметьте карты одной редкости. Одна карта даёт случайную карту редкостью ниже, две — случайную другую карту
            той же редкости, три — случайную карту редкостью выше. Некоторые одинаковые карты складываются в особые.</p>
          <div className="combine-bar" aria-live="polite">
            <span className="small">
              {!plan ? "Карты не выбраны" : "error" in plan ? <span className="err">{plan.error}</span>
                : <>Выбрано {picked.length}: получится <b>{plan.text}</b></>}
            </span>
            <button disabled={!plan || "error" in plan || busy} onClick={combine}>Превратить</button>
          </div>
        </>
      )}
      {h.cards.length === 0 ? <p className="muted small">Новая карта приходит раз в 2 часа.</p> : (
        <Cards label="Карты Хранителя">
          {h.cards.map((c, i) => <HandCard key={`${i}:${c}`} h={h} id={c} meta={h.cardMeta?.[i] ?? null}
            pick={merging ? { on: picked.includes(i), toggle: () => toggle(i) } : undefined}
            onUse={(value) => call("card", value === undefined ? { index: i } : { index: i, value })} />)}
        </Cards>
      )}
    </>
  );
}

/** A card in the hand. Race / archetype / class change cards let the player pick the new value first.
 * While combining, the card's button marks it for the combine instead of playing it. */
function HandCard({ h, id, meta, pick, onUse }: { h: HeroState; id: number; meta: Record<string, any> | null;
  pick?: { on: boolean; toggle: () => void }; onUse: (value?: string) => void }) {
  const c = CARDS[id];
  const [val, setVal] = useState("");
  const { text, when } = cardText(id, h.level);
  const change = !pick && c.effect === "ChangeHabit" ? { options: habitCardOptions(h, id) as [string, string, string?][], blocked: habitCardOptions(h, id).length ? undefined : "Обе черты на пределе: карта ничего не изменит" }
    : !pick && ["ChangeRace", "ChangeArchetype", "ChangeClass", "ChangePreference"].includes(c.effect) ? changeCardOptions(h, c.effect) : null;
  const chosen = change && change.options.some((o) => o[0] === val) ? val : change?.options[0]?.[0] ?? "";
  return (
    <GameCard title={c.title} subtitle={meta?.name} rarity={c.rarity} effect={c.effect} when={pick ? undefined : when} text={text}
      picked={pick?.on} dim={!!pick && !!c.gift}
      note={change?.blocked ? <p className="gc-note">{change.blocked}</p> : pick && c.gift ? <p className="gc-note">Подарок, не превращается</p> : null}>
      {pick ? (
        <button className={pick.on ? "on" : ""} aria-pressed={pick.on} disabled={!!c.gift} onClick={pick.toggle}>{pick.on ? "Отмечена" : "Отметить"}</button>
      ) : (
        <>
          {change && !change.blocked && (
            <select aria-label="Что выбрать" value={chosen} onChange={(e) => setVal(e.target.value)}>
              {change.options.some((o) => o[2])
                ? [...new Set(change.options.map((o) => o[2]))].map((g) => (
                  <optgroup key={g} label={g}>
                    {change.options.filter((o) => o[2] === g).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </optgroup>))
                : change.options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          )}
          <button disabled={!cardPlayable(id) || !!change?.blocked || (!!change && !chosen)} onClick={() => onUse(change ? chosen : undefined)}>Применить</button>
        </>
      )}
    </GameCard>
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

function raceName(h: HeroState) {
  return raceTitle(h.race, h.gender);
}

function Activity({ h, onChoose }: { h: HeroState; onChoose: (o: string) => void }) {
  if (h.mode === "fight" && h.monster) {
    return (
      <div className="activity">
        <p><b><EntityLink kind="mobs" id={h.monster.name} /></b> <span className="muted">{h.monster.type}, ур. {h.monster.level}</span></p>
        <Bar label="Здоровье врага" value={h.monster.hp} max={h.monster.maxHp} kind="foe" />
      </div>
    );
  }
  if (h.mode === "travel" && h.quest) {
    const q = h.quest, task = q.task;
    const line = q.stack ?? [];
    const doing = !task ? "" : task.k === "move" ? (task.stop < 1 ? `дорога на ${placeName(task.to)}` : `путь: ${placeName(task.to)}`)
      : task.k === "near" ? `бродит в окрестностях: ${placeName(task.place)}` : "проводит время в городе";
    return (
      <div className="activity">
        <p>Задание: <b>{q.title}</b></p>
        {line.length > 1 && (
          <ol className="quest-line small">
            {line.slice(1).map((s) => <li key={s.uid}>{s.title}</li>)}
          </ol>
        )}
        <Bar label="Задание" value={Math.round((q.percent ?? 0) * 100)} max={100} kind="exp" />
        {task?.k === "move" && <Bar label={doing} value={q.progress} max={q.length} kind="exp" />}
        {task && task.k !== "move" && <p className="muted small"><EntityLink kind="hero" id={h.name} /> {doing}.</p>}
        {q.choice && (
          <div className="choices">
            <p className="muted small">Впереди выбор: <EntityLink kind="hero" id={h.name} /> собирается {q.choice.current}.{q.choice.alts.length ? " Подсказать иное (повлияет на черты характера):" : ""}</p>
            {q.choice.alts.map((o) => (
              <button key={o.uid} onClick={() => onChoose(o.uid)}>{o.text}</button>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (h.mode === "dead") return <p className="activity">Душа героя отдыхает. Осталось ходов: {h.modeTicks}.</p>;
  if (h.mode === "return") return <p className="activity">Дорога к городу. Осталось ходов: {h.modeTicks}.</p>;
  return <p className="activity">Отдых, торговля и сборы в городе {h.town}.</p>;
}

function Bar({ label, value, max, kind, big }: { label: string; value: number; max: number; kind: string; big?: boolean }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className={big ? "bar big" : "bar"} role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max}>
      <div className="bar-top"><span>{label}</span><span>{Math.round(value)} / {max}</span></div>
      <div className="bar-track"><div className={`bar-fill ${kind}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** Chips (or list rows) that reveal their description on tap: hover titles don't work on phones. */
function Explain({ items, list }: { items: { id: string; label: string; extra?: string; desc?: string }[]; list?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const cur = items.find((i) => i.id === open);
  return (
    <div className="explain">
      <div className={list ? "explain-list" : "explain-chips"}>
        {items.map((i) => (
          <button key={i.id} type="button" className={`${list ? "row" : "chip"}${open === i.id ? " on" : ""}`} aria-expanded={open === i.id}
            title={i.desc} onClick={() => setOpen(open === i.id ? null : i.id)}>
            <span>{i.label}</span>{i.extra && <span className="muted">{i.extra}</span>}
          </button>
        ))}
      </div>
      {cur && <p className="small explain-desc">{cur.desc || "Описания нет."}</p>}
    </div>
  );
}

function RacePicker({ race, gender, onPick }: { race: string; gender: "m" | "f"; onPick: (id: string) => void }) {
  const r = RACE_INFO[race] ?? RACE_INFO.HUMAN;
  const rel = RELIGIONS[RACE_RELIGION[race] ?? "PRAY"]?.[0];
  return (
    <div className="race-picker">
      <h3 className="pick-title">Раса</h3>
      {RACE_GROUPS.map(([g, title]) => (
        <div key={g} className="race-group">
          <p className="muted small race-group-title">{title}</p>
          <div className="race-grid">
            {RACES.filter(([id]) => RACE_INFO[id]?.group === g).map(([id]) => (
              <button type="button" key={id} className={"race-btn" + (race === id ? " on" : "")} onClick={() => onPick(id)} aria-pressed={race === id}>
                <img className="race-thumb" src={`/art/profile/${id.toLowerCase()}-${gender}.webp`} alt="" loading="lazy" />
                <b>{raceTitle(id, gender)}</b>
                <span className="small">{RACE_INFO[id].tagline}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="race-detail">
        <h4><EntityLink kind="races" id={race}>{raceTitle(race, gender)}</EntityLink> <span className="muted small">· {r.many}</span></h4>
        <p className="small">{r.desc}</p>
        <dl className="small">
          <dt>Облик</dt><dd>{r.look}</dd>
          <dt>Уклад</dt><dd>{r.culture}</dd>
          <dt>Родные края</dt><dd>{r.home}</dd>
          <dt>Особенность</dt><dd>{r.quirk}</dd>
          <dt>В игре</dt><dd>Обряд: {rel}. Дорога в города своего народа для героя чуть короче.</dd>
        </dl>
      </div>
    </div>
  );
}

const archetypeName = (h: HeroState) => HERO_ARCHETYPES.find((a) => a.id === h.archetype)?.name;
const className = (h: HeroState) => HERO_CLASSES.find((c) => c.id === h.heroClass)?.name;

/** Level 3: choose an archetype; level 13: choose a class from those the collected abilities allow. */
function PickPanel({ h, onPick }: { h: HeroState; onPick: (o: Record<string, string>) => void }) {
  const what = pendingPick(h);
  const ticksLeft = Math.max(0, (h.pickDue ?? 0) - h.stats.ticks);
  const left = ticksLeft > 240 ? `${Math.ceil(ticksLeft / 240)} ч` : `${Math.max(1, Math.ceil(ticksLeft / 4))} мин`;
  if (!what) {
    if (h.level < ARCHETYPE_LEVEL && !h.archetype) return <p className="muted small">На {ARCHETYPE_LEVEL}-м уровне герой выберет архетип: рубака, кудесник или словоблуд.</p>;
    if (h.level < CLASS_LEVEL) return <p className="muted small">На {CLASS_LEVEL}-м уровне откроется выбор класса: варианты зависят от собранных способностей.</p>;
    return null;
  }
  const has = (keys: string[]) => keys.filter((k) => h.abilities[k]).map((k) => ABILITIES[k]?.name ?? k);
  return (
    <div className="choices pick">
      <h3>{what === "archetype" ? "Архетип героя" : "Класс героя"}</h3>
      <p className="muted small">
        {what === "archetype"
          ? "Архетип определяет, какие способности и вещи будут попадаться чаще. На 13-м уровне внутри него откроется выбор класса."
          : "Классы предложены по способностям, которые герой уже собрал. Класс даёт постоянный бонус и чаще предлагает свои способности."}
        {" "}Если не выбрать, через {left} герой решит сам.
      </p>
      {what === "archetype"
        ? HERO_ARCHETYPES.map((a) => (
          <button key={a.id} title={a.desc} onClick={() => onPick({ archetype: a.id })}>
            <b>{a.name}</b> <span className="small">— {a.desc}</span>
          </button>))
        : heroClassOptions(h).map((c) => {
          const fit = has(c.keys);
          return (
            <button key={c.id} title={c.desc} onClick={() => onPick({ heroClass: c.id })}>
              <b>{c.name}</b> <span className="small">({perkLabel(c)}) — {c.desc}{fit.length ? ` Подходит: ${fit.join(", ")}.` : ""}</span>
            </button>);
        })}
    </div>
  );
}

function CreateHero({ onCreate, err }: { onCreate: (o: { name: string; gender: "m" | "f"; race: string; archetype: string }) => void; err: string }) {
  const [name, setName] = useState("");
  const [gender, setGender] = useState<"m" | "f">("m");
  const [race, setRace] = useState("HUMAN");
  const [archetype, setArchetype] = useState("PHYSICAL");
  return (
    <section className="card narrow">
      <h2>Новый герой</h2>
      <p className="muted">Вы — Янтарный дух. Герой будет странствовать сам, а вы сможете иногда его благословлять, подсказывать выбор и разыгрывать карты.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); onCreate({ name, gender, race, archetype }); }}>
        <label>Имя<input required minLength={2} maxLength={24} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="seg">
          <button type="button" className={gender === "m" ? "on" : ""} onClick={() => setGender("m")}>Герой</button>
          <button type="button" className={gender === "f" ? "on" : ""} onClick={() => setGender("f")}>Героиня</button>
        </div>
        <RacePicker race={race} gender={gender} onPick={setRace} />
        <h3 className="pick-title">Архетип</h3>
        <div className="race-grid">
          {HERO_ARCHETYPES.map((a) => (
            <button type="button" key={a.id} className={"race-btn" + (archetype === a.id ? " on" : "")} onClick={() => setArchetype(a.id)} aria-pressed={archetype === a.id}>
              <b>{a.name}</b><span className="small">{a.desc}</span>
            </button>
          ))}
        </div>
        <p className="muted small">Архетип определяет стиль боя и какие способности герою предлагают чаще. Класс внутри архетипа герой выберет позже, на {CLASS_LEVEL}-м уровне.</p>
        {err && <p className="err">{err}</p>}
        <button className="primary">Отправить в мир</button>
      </form>
    </section>
  );
}

const TOP_SORTS = [["level", "Уровень"], ["kills", "Победы"], ["quests", "Задания"], ["collection", "Коллекция"]] as const;
type TopRow = { name: string; level: number; kills?: number; quests?: number; collection?: number; deaths?: number };
function Top({ characters = false }: { characters?: boolean }) {
  const [sort, setSort] = useState<(typeof TOP_SORTS)[number][0]>("level");
  const [rows, setRows] = useState<TopRow[] | null>(null);
  const [full, setFull] = useState(true);
  useEffect(() => {
    setRows(null);
    supabase.rpc("leaderboard_stats", { p_sort: sort, p_limit: 50 }).then(async ({ data, error }) => {
      if (!error) return setRows(data || []);
      // Older database without leaderboard_stats: fall back to the level-only board.
      setFull(false);
      const r = await supabase.rpc("leaderboard", { p_limit: 50 });
      setRows(r.data || []);
    });
  }, [sort]);
  const n = (x?: number) => (x ?? 0).toLocaleString("ru-RU");
  return (
    <section className="card narrow wide">
      <Chapter num={9} kicker="Летопись" title={characters ? "Персонажи" : "Рейтинг"} lead="Самые живучие, самые занятые и самые запасливые герои мира." />
      {full && (
        <div className="seg wrap">
          {TOP_SORTS.map(([k, l]) => <button key={k} className={sort === k ? "on" : ""} onClick={() => setSort(k)}>{l}</button>)}
        </div>
      )}
      {!rows ? <p className="muted">Загрузка…</p> : rows.length === 0 ? <p className="muted">Пока никого.</p> : (
        <table className="top-table">
          <thead><tr><th>#</th><th>Герой</th><th>Ур.</th>{full && <><th>Победы</th><th>Задания</th><th>Коллекция</th></>}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="muted">{i + 1}</td><td><EntityLink kind="hero" id={r.name} /></td>
                <td className={sort === "level" ? "hl" : ""}>{r.level}</td>
                {full && <><td className={sort === "kills" ? "hl" : ""}>{n(r.kills)}</td><td className={sort === "quests" ? "hl" : ""}>{n(r.quests)}</td><td className={sort === "collection" ? "hl" : ""}>{n(r.collection)}</td></>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function About() {
  return (
    <section className="card narrow prose">
      <Chapter num={11} kicker="Послесловие" title="О проекте" />
      <p>«Амберские Хвосцы» — браузерная ZPG (zero player game): герой действует сам, а игрок лишь изредка вмешивается.</p>
      <h3>Как играть</h3>
      <ul>
        <li><b>Герой живёт сам.</b> Игра идёт на сервере, даже когда вкладка закрыта. Что случилось за время отсутствия (до трёх дней), расскажет Летопись.</li>
        <li><b>Вы — Хранитель.</b> Помогайте герою благословениями и картами. Карт 79, в руке до 56, лишние ждут в запасе.</li>
        <li><b>Шесть народов, восемь городов.</b> Народы недолюбливают друг друга, иногда безответно. Жить по соседству это не мешает.</li>
        <li><b>Городами правят Мастера.</b> Рынки и конфликты меняются их голосованием. Помог врагу города — ждите разбирательства.</li>
        <li><b>Гильдии и Книга Судеб.</b> Гильдии раз в неделю расширяют известный мир, Книга Судеб утверждает заявки.</li>
        <li><b>Газета и арена.</b> Газета выходит раз в неделю, на арене герои дерутся один на один.</li>
      </ul>
      <h3>Источники и лицензия</h3>
      <p>
        Механики вдохновлены игрой «Сказка» (<a href="https://the-tale.org" target="_blank" rel="noreferrer">the-tale.org</a>).
        Числовые данные (уровни, параметры, эффекты карт и способностей, баланс) взяты из открытого репозитория{" "}
        <a href="https://github.com/the-tale/the-tale" target="_blank" rel="noreferrer">github.com/the-tale/the-tale</a> (каталог docs/lore)
        и распространяются на условиях лицензии BSD-3-Clause. Названия и тексты артефактов, спутников, способностей,
        карт и коллекции написаны для «Янтарных сказок» заново.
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
      <p className="muted small">«Амберские Хвосцы» — независимый проект и не связан с авторами «Сказки».</p>
    </section>
  );
}
