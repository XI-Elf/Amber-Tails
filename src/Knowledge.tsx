import { useState } from "react";
import Lore from "./Lore";
import { Chapter, Icon } from "./ui/Ornament";
import { ABILITIES } from "../api/_lib/tale";
import { ARCHETYPE_LEVEL, CLASS_LEVEL, HERO_ARCHETYPES, HERO_CLASSES, perkLabel } from "../api/_lib/classes";

type Kind = "mobs" | "artifacts" | "companions" | "abilities" | "cards";
const SECTIONS: { id: Kind; label: string; hint: string }[] = [
  { id: "mobs", label: "Бестиарий", hint: "Существа и опасности Янтарного Уступа" },
  { id: "artifacts", label: "Артефакты", hint: "Вещи, свойства и происхождение" },
  { id: "companions", label: "Спутники", hint: "Попутчики, их особенности и способности" },
  { id: "abilities", label: "Способности", hint: "Умения и их действие" },
  { id: "cards", label: "Карты Хранителя", hint: "Карты, которыми Хранитель вмешивается в путь" },
];

export default function Knowledge() {
  const [section, setSection] = useState<Kind>("mobs");
  const current = SECTIONS.find((x) => x.id === section)!;
  return (
    <div className="knowledge-page">
      <section className="card knowledge-shell">
        <Chapter num={3} kicker="Справочник Янтарного Уступа" title="Знания"
          lead="Существа, вещи, попутчики и силы, встречающиеся в странствиях." />
        <nav className="knowledge-tabs" aria-label="Разделы знаний">
          {SECTIONS.map((item) => (
            <button key={item.id} type="button" className={section === item.id ? "on" : ""}
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}>
              <Icon name={item.id} size={19} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <p className="knowledge-hint">{current.hint}</p>
        {section === "abilities" && <Paths />}
        <Lore key={section} kind={section} />
      </section>
    </div>
  );
}

/** Archetypes (level 3) and classes (level 13) */
function Paths() {
  return (
    <div className="paths">
      <h3>Пути и классы</h3>
      <p className="muted small">
        Новый герой начинает без пути. На {ARCHETYPE_LEVEL}-м уровне он выбирает один из трёх путей, на {CLASS_LEVEL}-м — класс внутри пути.
        Какие классы предложат, зависит от уже собранных способностей. Если Янтарный дух не подскажет за сутки, герой решит сам.
      </p>
      {HERO_ARCHETYPES.map((a) => (
        <div key={a.id}>
          <p><b>{a.name}</b> — {a.desc}</p>
          <ul className="small">
            {HERO_CLASSES.filter((c) => c.archetype === a.id).map((c) => (
              <li key={c.id}><b>{c.name}</b> ({perkLabel(c)}): {c.desc} <span className="muted">Подходят способности: {c.keys.map((k) => ABILITIES[k]?.name ?? k).join(", ")}.</span></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
