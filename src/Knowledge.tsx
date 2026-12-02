import { useState } from "react";
import Lore from "./Lore";
import { Chapter, Icon } from "./ui/Ornament";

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
        <Lore key={section} kind={section} />
      </section>
    </div>
  );
}
