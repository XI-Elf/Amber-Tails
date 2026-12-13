import { Icon } from "./ui/Ornament";
import type { ReactNode } from "react";
import { LORE_LABELS, type LoreKind } from "./EntityLink";

export const ENCYCLOPEDIA_SECTIONS = ["regions", "mobs", "artifacts", "companions", "abilities", "cards", "races", "factions", "titles", "community"] as const;
const sectionLabel = (kind: LoreKind | "regions") => kind === "regions" ? "Края и земли" : LORE_LABELS[kind];

export default function EncyclopediaLayout({ children, section }: { children: ReactNode; section?: LoreKind | "regions" }) {
  return <div className="knowledge-page">
    <section className="card knowledge-shell">
      <header className="wiki-masthead"><a href="#/tab/knowledge">Энциклопедия Amber Tails</a><span>Статьи о Янтарном Уступе</span></header>
      <div className="wiki-layout">
        <label className="wiki-mobile-nav">Раздел энциклопедии
          <select value={section ?? ""} onChange={event => { location.hash = `#/tab/knowledge${event.target.value ? `/${event.target.value}` : ""}`; }}>
            <option value="">Главная страница</option>
            {ENCYCLOPEDIA_SECTIONS.map(kind => <option key={kind} value={kind}>{sectionLabel(kind)}</option>)}
          </select>
        </label>
        <nav className="wiki-sidebar" aria-label="Разделы энциклопедии">
          <strong>Энциклопедия</strong>
          <a href="#/tab/knowledge" aria-current={!section ? "page" : undefined}>Главная страница</a>
          <span className="wiki-sidebar-heading">Разделы</span>
          {ENCYCLOPEDIA_SECTIONS.map(kind => <a key={kind} href={`#/tab/knowledge/${kind}`}
            aria-current={section === kind ? "page" : undefined}><Icon name={kind === "regions" ? "world" : kind === "races" ? "hero" : "knowledge"} />{sectionLabel(kind)}</a>)}
        </nav>
        <article className="wiki-content">{children}</article>
      </div>
    </section>
  </div>;
}
