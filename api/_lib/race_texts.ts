// Russian game texts for city policy, city events (cases) and markets. Causes and consequences come from the event's
// own data (city, Master, people, hero, conflict), never invented here. Tone: docs/LORE_STYLE.md.
import { RACE_INFO } from "./setting.js";
import type { CaseOutcome, MarketMode } from "./race_config.js";

/** people in the plural, lower case: «орки» */
export const peopleName = (race: string) => RACE_INFO[race]?.many ?? race;

export const TEXTS = {
  /** one line in the chronicle when the rules start working in a world */
  launch: () =>
    "Мастера всех городов Уступа получили по новой печати для решений, а летописцы — по новой графе «кто кому что продал и зачем». " +
    "С этого часа помощь стороне открытого конфликта с городской властью разбирают на общем городском собрании, а не в подворотне. " +
    "Прошлые грехи не считаются: печати свежие, чернила ещё не высохли.",
  /** a Master opened a direct conflict of the city with a people */
  conflictOpened: (master: string, city: string, side: string) =>
    `Мастер ${master} от имени ${city} объявил открытый конфликт: ${peopleName(side)} теперь числятся в городской книге на странице «неприятности». ` +
    "Жить в городе им никто не запрещает, но громовые котлы на рынке теперь смотрят на них с подозрением.",
  conflictClosed: (city: string, side: string) =>
    `${city} закрыл открытый конфликт с народом «${peopleName(side)}». Страницу «неприятности» не вырвали, а аккуратно подшили: вдруг пригодится.`,
  /** a case is opened (the first consequence of a violation; no sanction yet) */
  caseOpened: (hero: string, city: string, side: string, conflictSince: string) =>
    `В ${city} открыто общее городское дело: герой ${hero} помог стороне «${peopleName(side)}» в конфликте, который город ведёт с ${conflictSince}. ` +
    "Санкций пока нет: сначала собрание, протоколы и обязательный пирог для присяжных. Любой герой может вмешаться.",
  /** options players can pick while the case is open */
  options: {
    closed: "Заступиться: это была частная услуга, а не военная поставка",
    agreement: "Предложить мировую: виновник возмещает ущерб, город делает вид, что так и задумано",
    restriction: "Поддержать обвинение: пусть торгует через посредников, раз такой отзывчивый",
  } as Record<CaseOutcome, string>,
  /** the outcome is applied once, after the case is resolved */
  caseResolved: (hero: string, city: string, outcome: CaseOutcome, byPlayers: boolean, days: number) =>
    (byPlayers ? `Собрание в ${city} решило дело героя ${hero}: ` : `Дело героя ${hero} в ${city} закрылось по уставу, потому что на собрание никто не пришёл: `) +
    (outcome === "closed" ? "дело закрыто, протоколы ушли на растопку громового котла."
      : outcome === "agreement" ? "заключено соглашение. Обе стороны недовольны, значит, оно справедливое."
      : `введено ограничение: ${days} дн. герою торговать в городе только через посредников, по ценам чёрного рынка и с честным лицом.`),
  /** a Masters' decision changed the city order */
  marketChanged: (city: string, side: string, mode: MarketMode | null) =>
    `Мастера ${city} пересмотрели рынок для народа «${peopleName(side)}»: ` +
    (mode === "black" ? "легальные прилавки для них закрыты, торговля идёт через посредников и чёрный рынок."
      : mode === "open" ? "город считает их союзниками, торговля открыта без расовых наценок."
      : mode === "neutral" ? "торговля по базовым ценам, без любви, но и без наценок."
      : "решение отменено, всё как было до печати."),
  stanceChanged: (city: string, side: string, stance: "support" | "oppose" | null) =>
    `${city} ${stance === "support" ? "официально поддерживает" : stance === "oppose" ? "официально не поддерживает" : "больше никак не относится к"} народ «${peopleName(side)}». ` +
    "Решение записано в трёх экземплярах, один из которых уже съела моль.",
  agreement: (city: string, side: string, text: string) => `${city} заключил соглашение с народом «${peopleName(side)}»: ${text}`,
  guildStanding: (city: string, guild: string, delta: number) =>
    `Мастера ${city} ${delta >= 0 ? "отметили заслуги" : "записали претензии к"} гильдии «${guild}».`,
  /** warning in the hero's diary when the market conditions are not the base ones */
  tradeWarning: (city: string, mode: MarketMode, pct: number, restricted: boolean) =>
    restricted
      ? `В ${city} герою всё ещё припоминают городское дело: торговать пришлось через посредника, наценка ${pct}%.`
      : mode === "black"
        ? `В ${city} для таких, как герой, легальный рынок закрыт: посредник берёт ${pct}% за риск и за то, что не задаёт вопросов.`
        : `В ${city} рыночные условия особые: ${pct}%.`,
  supplyCut: (city: string, reason: string) =>
    `Поставки в ${city} прервались: ${reason}. Город ест запасы и делает вид, что так и планировал.`,
  supplyRestored: (city: string) => `Поставки в ${city} восстановлены. Запасы снова можно не трогать, а обсуждать.`,
};
