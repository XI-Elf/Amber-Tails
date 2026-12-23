// Keeper cards drawn as playing cards: title on top, picture in the middle, what it does at the bottom,
// and the hand as a swipeable fan («калейдоскоп») where the centred card stands upright and the rest lean away.
// Painted card faces live in public/art/cards/<slug>.webp and are listed in public/art/manifest.json (art guide, issue #11);
// a card with no picture falls back to an SVG emblem by its kind of effect, tinted by rarity.
import { Children, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ICONS } from "./Ornament";

/* ---------- art: slug + manifest ---------- */
const TR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "j", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};
/** art guide §13.1: «Горсть звонких» → gorst-zvonkih */
export function artSlug(name: string) {
  return [...name.toLowerCase()].map((ch) => TR[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

type ArtEntry = { file: string; thumb?: string; focus?: [number, number] };
let manifest: Promise<Record<string, ArtEntry>> | null = null;
let loaded: Record<string, ArtEntry> | null = null; // once known, new cards are painted from the first frame
function cardArtManifest() {
  manifest ??= fetch("/art/manifest.json")
    .then((r) => (r.ok && (r.headers.get("content-type") ?? "").includes("json") ? r.json() : {}))
    .then((m: { cards?: Record<string, ArtEntry> }) => m?.cards ?? {})
    .catch(() => ({}))
    .then((m: Record<string, ArtEntry>) => (loaded = m));
  return manifest;
}
function useCardArt(title: string): ArtEntry | null {
  const [art, setArt] = useState<ArtEntry | null>(() => loaded?.[artSlug(title)] ?? null);
  useEffect(() => { let live = true; cardArtManifest().then((m) => live && setArt(m[artSlug(title)] ?? null)); return () => { live = false; }; }, [title]);
  return art;
}

/* ---------- placeholder emblems by kind of effect ---------- */
const EXTRA: Record<string, ReactNode> = {
  coins: <><ellipse cx="9" cy="17.5" rx="6.5" ry="2.6" /><path d="M2.5 14.5c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6v2.2c0 1.4-2.9 2.6-6.5 2.6s-6.5-1.2-6.5-2.6Z" opacity=".7" /><ellipse cx="9" cy="13.4" rx="6.5" ry="2.6" /><ellipse cx="15.5" cy="7.5" rx="6" ry="2.4" /><path d="M9.5 7.5c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4v2.6c0 1.3-2.7 2.4-6 2.4-1.2 0-2.4-.2-3.3-.4" opacity=".7" /></>,
  star: <path d="M12 1.5 14.6 9 22.5 9.3 16.3 14.2 18.5 22 12 17.5 5.5 22 7.7 14.2 1.5 9.3 9.4 9Z" />,
  heart: <path d="M12 21.2 3.6 13C1.2 10.6 1.4 6.6 4 4.6c2.4-1.8 5.6-1.2 7.4 1.1l.6.8.6-.8c1.8-2.3 5-2.9 7.4-1.1 2.6 2 2.8 6 .4 8.4Z" />,
  road: <><path d="M12 1.6 14.2 9.8 22.4 12 14.2 14.2 12 22.4 9.8 14.2 1.6 12 9.8 9.8Z" /><circle cx="12" cy="12" r="2" fill="var(--gc-bg, #fff)" /></>,
  flag: <path d="M4 2h2v20H4Zm3 1.2c3.2-1.6 5.4 1.6 8.6.4 1.6-.6 3-.6 4.4 0v9.6c-1.4-.6-2.8-.6-4.4 0-3.2 1.2-5.4-2-8.6-.4Z" />,
  mask: <path d="M2.5 5.5c3.2 1.2 6.2 1 9.5-.6 3.3 1.6 6.3 1.8 9.5.6.6 6.6-2 13.2-9.5 15-7.5-1.8-10.1-8.4-9.5-15Zm5.2 5.3c-1 0-1.9.6-2.3 1.4 1.6.9 3.2.9 4.6 0-.5-.8-1.3-1.4-2.3-1.4Zm8.6 0c-1 0-1.8.6-2.3 1.4 1.4.9 3 .9 4.6 0-.4-.8-1.3-1.4-2.3-1.4ZM8.6 15.6c2.2 1.6 4.6 1.6 6.8 0-.6 2-1.8 3-3.4 3s-2.8-1-3.4-3Z" />,
};
const KIND: Record<string, string> = {
  AddGold: "coins", KeepersGoods: "coins",
  AddExperience: "star",
  GetArtifact: "artifacts", SharpRandomArtifact: "artifacts", RepairRandomArtifact: "artifacts", UpgradeArtifact: "artifacts", SharpAllArtifacts: "artifacts", RepairAllArtifacts: "artifacts",
  InstantMonsterKill: "mobs",
  GetCompanion: "companions", AddCompanionExpirence: "companions", ReleaseCompanion: "companions", FreezeCompanion: "companions",
  HealCompanion: "heart", Regeneration: "heart",
  ShortTeleport: "road", LongTeleport: "road", StopIdleness: "road", CancelQuest: "road",
  ChangeHabit: "mask", ChangePreference: "mask", ChangeItemOfExpenditure: "mask", ChangeHistory: "mask",
  ResetAbilities: "abilities", ChangeAbilitiesChoices: "abilities",
  GiveCommonCards: "cards",
  AddPoliticPower: "top", GiveStability: "top", QuestForPlace: "top", QuestForPerson: "top",
  CreateClan: "flag", AddClansPoints: "flag", QuestForEmissary: "flag",
  ChangeRace: "hero", ChangeArchetype: "hero", ChangeClass: "hero",
};
function Emblem({ effect }: { effect: string }) {
  const k = KIND[effect] ?? "cards";
  return <svg className="gc-emblem" viewBox="0 0 24 24" fill="currentColor" aria-hidden>{EXTRA[k] ?? ICONS[k] ?? ICONS.cards}</svg>;
}

/** the picture in the middle of a card: real art if the manifest lists it, otherwise a lit emblem */
function CardPicture({ title, effect }: { title: string; effect: string }) {
  const art = useCardArt(title);
  if (art) {
    const [fx, fy] = art.focus ?? [0.5, 0.4];
    return <div className="gc-pic"><img src={`/art/${art.file}`} alt="" loading="lazy" style={{ objectPosition: `${fx * 100}% ${fy * 100}%` }} /></div>;
  }
  return (
    <div className="gc-pic gc-placeholder">
      <svg className="gc-rays" viewBox="0 0 100 70" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2, b = a + Math.PI / 24;
          return <path key={i} d={`M50 35 L${50 + Math.cos(a) * 90} ${35 + Math.sin(a) * 90} L${50 + Math.cos(b) * 90} ${35 + Math.sin(b) * 90}Z`} />;
        })}
      </svg>
      <Emblem effect={effect} />
    </div>
  );
}

/* ---------- one card ---------- */
export const RARITY = ["обычная", "необычная", "редкая", "эпическая", "легендарная"];
export function GameCard({ title, subtitle, rarity, effect, when, text, picked, dim, children, note }: {
  title: string; subtitle?: string; rarity: number; effect: string; when?: string; text: string;
  picked?: boolean; dim?: boolean; note?: ReactNode; children?: ReactNode;
}) {
  const art = useCardArt(title);
  const cls = `gcard r${rarity}${picked ? " picked" : ""}${dim ? " dim" : ""}`;
  // painted card: the picture is the whole face (title, rarity, short effect and kind are drawn on it);
  // the exact rules line, the condition and the controls sit under it
  if (art) return (
    <article className={`${cls} gcard-art`} aria-label={`${title}, ${RARITY[rarity]} карта`}>
      <img className="gc-face" src={`/art/${art.file}`} alt={`${title}. ${text}`} loading="lazy" draggable={false} />
      {subtitle && <p className="gc-sub">{subtitle}</p>}
      {when && <p className="gc-when-line">{when}</p>}
      <details className="gc-more"><summary>Подробнее</summary><p>{text}</p></details>
      {note}
      {children && <div className="gc-foot">{children}</div>}
      {picked && <span className="gc-check" aria-hidden>✓</span>}
    </article>
  );
  return (
    <article className={cls} aria-label={`${title}, ${RARITY[rarity]} карта`}>
      <header className="gc-head">
        <h4 className="gc-title">{title}</h4>
        {subtitle && <p className="gc-sub">{subtitle}</p>}
      </header>
      <CardPicture title={title} effect={effect} />
      <div className="gc-rarity"><span className="gc-gems" aria-hidden>{"◆".repeat(rarity + 1)}</span> {RARITY[rarity]}{when && <span className="gc-when"> · {when}</span>}</div>
      <p className="gc-text">{text}</p>
      {note}
      {children && <div className="gc-foot">{children}</div>}
      {picked && <span className="gc-check" aria-hidden>✓</span>}
    </article>
  );
}

/** Every card whole, side by side: used while combining, when several cards are compared and marked. */
export function CardGrid({ children, label }: { children: ReactNode; label: string }) {
  return <div className="card-grid" role="group" aria-label={label}>{children}</div>;
}

/* ---------- the hand: a swipeable fan ---------- */
/** Horizontal scroll-snap track. Each card gets --d (signed distance from the centre in card widths): the centred card
 * stands upright, neighbours tilt and sink like a fan held in the hand. Tapping a side card brings it to the centre. */
export function CardFan({ children, label }: { children: ReactNode; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const items = Children.toArray(children);
  const [at, setAt] = useState(0);
  const frame = useRef(0);

  const layout = useCallback(() => {
    const el = track.current; if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0, bestD = Infinity;
    [...el.children].forEach((c, i) => {
      const s = c as HTMLElement;
      const d = (s.offsetLeft + s.offsetWidth / 2 - mid) / (s.offsetWidth || 1);
      s.style.setProperty("--d", d.toFixed(3));
      s.style.setProperty("--ad", Math.min(Math.abs(d), 3).toFixed(3));
      s.style.zIndex = String(100 - Math.round(Math.abs(d) * 10));
      if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = i; }
    });
    setAt(best);
  }, []);
  const onScroll = () => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(layout); };
  // open the hand on its middle card, so it fans out to both sides like cards held in the hand
  const opened = useRef(false);
  useLayoutEffect(() => {
    const el = track.current;
    if (el && !opened.current && items.length) {
      opened.current = true;
      const s = el.children[Math.floor((items.length - 1) / 2)] as HTMLElement | undefined;
      if (s) el.scrollLeft = s.offsetLeft + s.offsetWidth / 2 - el.clientWidth / 2;
    }
    layout();
  }, [layout, items.length]);
  useEffect(() => { const r = () => layout(); window.addEventListener("resize", r); return () => window.removeEventListener("resize", r); }, [layout]);

  const go = (i: number) => {
    const el = track.current; const s = el?.children[Math.max(0, Math.min(items.length - 1, i))] as HTMLElement | undefined;
    if (!el || !s) return;
    el.scrollTo({ left: s.offsetLeft + s.offsetWidth / 2 - el.clientWidth / 2, behavior: "smooth" });
  };

  return (
    <div className="fan" role="region" aria-roledescription="карусель" aria-label={label}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); } if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); } }}>
      <div className="fan-track" ref={track} onScroll={onScroll} tabIndex={0}>
        {items.map((child, i) => (
          <div className="fan-slot" key={i} aria-current={i === at || undefined}
            onClickCapture={(e) => { if (i !== at) { e.preventDefault(); e.stopPropagation(); go(i); } }}>
            {child}
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <div className="fan-nav">
          <button type="button" className="fan-arrow" aria-label="Предыдущая карта" disabled={at === 0} onClick={() => go(at - 1)}>‹</button>
          <span className="small muted" aria-live="polite">{at + 1} из {items.length}</span>
          <button type="button" className="fan-arrow" aria-label="Следующая карта" disabled={at >= items.length - 1} onClick={() => go(at + 1)}>›</button>
        </div>
      )}
    </div>
  );
}
