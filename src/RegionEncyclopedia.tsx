import { REGIONS } from "../api/_lib/world";
import { EntityLink } from "./EntityLink";
import { REGION_ARTICLES } from "./regionArticles";

const GROUPS = [
  { title: "Земли и возвышенности", kinds: ["mountains", "pumice", "forest", "swamp", "mist", "heath", "wrecks"] },
  { title: "Реки и озёра", kinds: ["river", "lake"] },
  { title: "Край Уступа и воздушные пути", kinds: ["cliff", "sky", "storm"] },
] as const;

const groupFor = (kind: string) => GROUPS.find(group => (group.kinds as readonly string[]).includes(kind));

export function RegionIndex() {
  return <>
    <p>Области Янтарного Уступа собраны по типу местности. Откройте название, чтобы прочитать полную статью; сведения об ещё не исследованных землях приведены как рассказы, а не как проложенные маршруты.</p>
    {GROUPS.map(group => <section key={group.title}>
      <h3>{group.title}</h3>
      <ul className="wiki-link-list">{REGIONS.filter(region => (group.kinds as readonly string[]).includes(region.kind)).map(region =>
        <li key={region.name}><EntityLink kind="regions" id={region.name}>{region.name}</EntityLink></li>)}</ul>
    </section>)}
  </>;
}

export function RegionArticle({ name }: { name: string }) {
  const region = REGIONS.find(item => item.name === name);
  if (!region) return <><h2>Область не найдена</h2><p>Такой записи в энциклопедии нет.</p></>;
  return <>
    <h2>{region.name}</h2>
    <p className="wiki-subtitle">География Янтарного Уступа · {groupFor(region.kind)?.title ?? "Края и земли"}</p>
    <aside className="wiki-infobox"><strong>{region.name}</strong><dl>
      <dt>Раздел</dt><dd>Края и земли</dd>
      <dt>Тип</dt><dd>{groupFor(region.kind)?.title ?? "Местность"}</dd>
    </dl></aside>
    <p>{region.desc}</p>
    <h3>Описание</h3>
    <p>{REGION_ARTICLES[region.name] ?? region.desc}</p>
  </>;
}
