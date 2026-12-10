// Amber Tails — factions: small peoples that live beside the six peoples of the Ledge but are not one of them.
// They are not playable, have no Masters and no share in a city's population (place.races), so they take no part
// in race relations, tension or markets. Where they live follows from their description:
//   ATTIC       — in every city (attics, stairs and ventilation are wherever there is a town);
//   MYCO        — only in cities at the edge of the Great Drop (grown in the shipyard vats, they need the spray from below);
//   WRITTEN_OFF — in no city at all: crews of undead air pirates on the roads and in the sky (their bestiary mobs).
// Ids are the ones these peoples had when they were briefly playable races (RETIRED_RACES in engine.ts),
// so old links like #/entry/races/ATTIC still find them.
import { MAP_H, MAP_W, PLACES } from "./world_data.js";
import { baseTerrain, hexDist } from "./landscape.js";

export interface FactionInfo {
  /** what the faction calls itself */
  name: string;
  /** one member: [male, female] */
  one: [string, string];
  /** the people as a whole */
  many: string;
  tagline: string;
  desc: string;
  look: string;
  culture: string;
  /** where they live, in words (the city list is computed: factionPlaces) */
  home: string;
  quirk: string;
  /** which cities they live in */
  where: "ALL_CITIES" | "GREAT_DROP" | "NO_CITIES";
  /** bestiary mobs that belong to the faction (names as in the bestiary) */
  mobs?: string[];
}

/** a city counts as standing at the Great Drop when the cliff edge is at most this many hexes away */
export const GREAT_DROP_RADIUS = 4;

export const FACTIONS: Record<string, FactionInfo> = {
  ATTIC: {
    name: "Чердачное товарищество",
    one: ["чердачник", "чердачница"], many: "чердачники",
    tagline: "Город — это мы, просто нас не видно.",
    desc: "Мелкий городской народец чердаков, лестниц и вентиляции. Знают заговоры от сквозняков и протечек, берут плату молоком и сплетнями. За стенами города чахнут: в поле не на что жаловаться управдому.",
    look: "Ростом по колено, в пыльных жилетках и с ключами на шее. Глаза привыкли к полумраку, уши — к чужим разговорам через перекрытия.",
    culture: "Товарищество зарегистрировано в каждом городе Уступа, но ни в одном не числится: по документам на чердаке живёт сквозняк. Чердачники ведут книгу протечек, торгуют тайными лазами и жгут благовония из старых газет. В городские дела не лезут, они в них просто уже находятся.",
    home: "Любой город Уступа: чердаки, лестничные пролёты, вентиляция и место за печной трубой.",
    quirk: "Знают все городские сплетни раньше, чем они случились, и все лазы, которых нет на планах.",
    where: "ALL_CITIES",
  },
  MYCO: {
    name: "Грибница Срыва",
    one: ["грибняк", "грибнячка"], many: "грибняки",
    tagline: "Нас много, и мы все обиделись.",
    desc: "Народ, выращенный в чанах верфей как живая шпаклёвка для корпусов и однажды решивший уволиться. Растут в темноте, думают грибницей и обижаются коллективно, сразу всей колонией. Живут только у кромки Великого Срыва: без сырого дыхания Пучины грибница сохнет и начинает думать по одному.",
    look: "Мягкие, пористые, со шляпками вместо волос и лёгким запахом погреба. На свету бледнеют, в тумане с Пучины расцветают.",
    culture: "Решения принимают всей колонией, поэтому медленно и навсегда. Бастуют с тех пор, как их уволили из шпаклёвки, а уволили их потому, что они бастовали. Приносят в жертву перегной и держат в подвалах верфей профсоюзную грибницу, которую нельзя распустить, потому что она везде.",
    home: "Только города у кромки Великого Срыва: подвалы верфей, сырые причалы и трещины в скале над Пучиной.",
    quirk: "Затягивают трещины в камне и корабельных бортах новой грибницей. Никогда не обижаются в одиночку.",
    where: "GREAT_DROP",
  },
  WRITTEN_OFF: {
    name: "Вольная команда Списанных",
    one: ["списанный", "списанная"], many: "списанные",
    tagline: "Умер по документам, живу по привычке.",
    desc: "Те, кого Туманная Канцелярия объявила умершими, а они не согласились. В город их не пускают: по документам их нет, а несуществующим вход воспрещён. Поэтому списанные сбились в пиратскую команду и берут своё на дорогах и в небе за пределами городов.",
    look: "Холодноватые на ощупь, бледные, в безупречно сохранившейся одежде той эпохи, когда их списали. Иногда скрипят. Треуголки носят даже те, у кого не осталось головы.",
    culture: "Налогов не платят по уважительной причине, на выборы не ходят, стоят в очереди на воскрешение уже не первое поколение. Почётное общество вольных воздухоплавателей их не признаёт: благотворительность требует справки о существовании. Добычу списанные делят поровну, потому что мёртвым всё равно, а живым обидно.",
    home: "Ни одного города. Тракты, обломки кораблей, кромка Срыва и воздушные пути Пучины.",
    quirk: "Им уже нечего терять, и это очень раскрепощает. Абордаж для них — способ напомнить, что они ещё здесь.",
    where: "NO_CITIES",
    mobs: ["Пират-неупокойник", "Матрос, забывший умереть", "Сорвавшийся штурман", "Безголовый боцман", "Утопленник Грозового Вала"],
  },
};

let dropDist: Map<number, number> | null = null;
/** hexes from a city to the nearest edge of the Great Drop */
export function distanceToGreatDrop(placeId: number): number {
  if (!dropDist) {
    const cliff: [number, number][] = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (baseTerrain(x, y) === "CLIFF") cliff.push([x, y]);
    dropDist = new Map(PLACES.map((p) => [p.id, cliff.reduce((d, [x, y]) => Math.min(d, hexDist(p.x, p.y, x, y)), Infinity)]));
  }
  return dropDist.get(placeId) ?? Infinity;
}

/** ids of the cities where a faction lives */
export function factionPlaces(id: string): number[] {
  const f = FACTIONS[id];
  if (!f) return [];
  if (f.where === "ALL_CITIES") return PLACES.map((p) => p.id);
  if (f.where === "GREAT_DROP") return PLACES.filter((p) => distanceToGreatDrop(p.id) <= GREAT_DROP_RADIUS).map((p) => p.id);
  return [];
}

/** factions living in a city */
export const placeFactions = (placeId: number): string[] => Object.keys(FACTIONS).filter((id) => factionPlaces(id).includes(placeId));

/** the faction a bestiary mob belongs to */
export const mobFaction = (mobName: string): string | undefined =>
  Object.keys(FACTIONS).find((id) => FACTIONS[id].mobs?.includes(mobName));
