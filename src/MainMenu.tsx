import { Icon } from "./ui/Ornament";
import "./main-menu.css";

const destinations = [
  ["world", "Мир"],
  ["knowledge", "Энциклопедия"],
  ["arena", "Арена"],
  ["collection", "Коллекция"],
] as const;

type MenuDestination = typeof destinations[number][0] | "hero" | "diary" | "newspaper" | "top" | "account" | "about";

export default function MainMenu({ signedIn, ready, onOpen }: {
  signedIn: boolean;
  ready: boolean;
  onOpen: (destination: MenuDestination) => void;
}) {
  return (
    <main className="start-menu">
      <header className="start-heading">
        <span className="start-emblem" aria-hidden="true"><Icon name="world" /></span>
        <h1>Amber Tails</h1>
        <p>Амберские Хвосцы</p>
      </header>

      <nav className="start-map" aria-label="Главное меню">
        <button
          type="button"
          className="start-panel start-panel--hero"
          disabled={!ready}
          onClick={() => onOpen("hero")}
        >
          <img src="/art/menu/hero.webp" alt="" {...{ fetchpriority: "high" }} />
          <span className="start-hero-caption">
            <span className="start-hero-location">Великий Срыв</span>
            <span className="start-action">{signedIn ? "К герою" : "Войти в игру"}</span>
          </span>
        </button>

        {destinations.map(([id, label]) => (
          <button key={id} type="button" className={`start-panel start-panel--${id}`} onClick={() => onOpen(id)}>
            <img src={`/art/menu/${id}.webp`} alt="" loading="lazy" decoding="async" />
            <span className="start-caption"><Icon name={id} />{label}</span>
          </button>
        ))}
      </nav>

      <nav className="start-links" aria-label="Другие разделы">
        <button type="button" onClick={() => onOpen("diary")}><Icon name="diary" />Летопись</button>
        <button type="button" onClick={() => onOpen("newspaper")}><Icon name="newspaper" />Газета</button>
        <button type="button" onClick={() => onOpen("top")}><Icon name="top" />Рейтинг</button>
        {signedIn && <button type="button" onClick={() => onOpen("account")}><Icon name="account" />Настройки</button>}
        <button type="button" onClick={() => onOpen("about")}><Icon name="about" />Об игре</button>
      </nav>
    </main>
  );
}
