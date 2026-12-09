// Russian game texts for city policy, city events (cases) and markets. Causes and consequences come from the event's
// own data (city, Master, people, hero, conflict), never invented here. Tone: docs/LORE_STYLE.md.
import { RACE_INFO } from "./setting.js";
import type { CaseOutcome, MarketMode } from "./race_config.js";

/** people in the plural, lower case: «орки» */
export const MODE_NAMES: Record<MarketMode, string> = { home: "родной", open: "союзный", neutral: "нейтральный", black: "чёрный рынок" };
export const BASIS_NAMES: Record<string, string> = {
  saved: "сохранённое решение", community: "постоянная община", treaty: "договор об открытом доступе", masters: "позиции Мастеров при запуске", decision: "решение Мастеров",
};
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
    (byPlayers ? `Собрание в ${city} решило дело героя ${hero}: ` : `Дело героя ${hero} в ${city} закрылось по уставу: на собрание никто не пришёл, а без голосов дело закрывают: `) +
    (outcome === "closed" ? "дело закрыто, протоколы ушли на растопку громового котла."
      : outcome === "agreement" ? "заключено соглашение. Обе стороны недовольны, значит, оно справедливое."
      : `введено ограничение: ${days} дн. герою торговать в городе только через посредников, по ценам чёрного рынка и с честным лицом.`),
  /** a Masters' decision changed the city order */
  marketChanged: (city: string, side: string, mode: MarketMode) =>
    `Мастера ${city} пересмотрели рынок для народа «${peopleName(side)}»: ` +
    (mode === "black" ? "легальные прилавки для них закрыты, торговля идёт через посредников и чёрный рынок."
      : mode === "open" ? "город считает их союзниками, торговля открыта без расовых наценок."
      : "торговля по базовым ценам, без любви, но и без наценок."),
  stanceChanged: (city: string, side: string, stance: "support" | "oppose") =>
    `${city} ${stance === "support" ? "официально поддерживает" : "официально не поддерживает"} народ «${peopleName(side)}». ` +
    "Решение записано в трёх экземплярах, один из которых уже съела моль.",
  agreement: (city: string, side: string, text: string) => `${city} заключил соглашение с народом «${peopleName(side)}»: ${text}`,
  guildStanding: (city: string, guild: string, delta: number) =>
    `Мастера ${city} ${delta >= 0 ? "отметили заслуги" : "записали претензии к"} гильдии «${guild}».`,
  /** warning in the hero's diary when the market conditions are not the base ones */
  /** the deal's price and its reason, as the server computed them */
  tradeWarning: (city: string, deal: "buy" | "sell", coins: number, pct: number, restricted: boolean, basis?: string) =>
    (restricted
      ? `В ${city} герою всё ещё припоминают городское дело: торговать пришлось через посредника`
      : `В ${city} для народа героя чёрный рынок (основание: ${BASIS_NAMES[basis ?? ""] ?? "решение Мастеров"}), посредник берёт за риск и за то, что не задаёт вопросов`) +
    `: ${deal === "buy" ? "покупка" : "продажа"} за ${coins} монет, поправка ${pct > 0 ? "+" : ""}${pct}%.`,
  supplyRestored: (city: string) => `Поставки в ${city} восстановлены. Запасы снова можно не трогать, а обсуждать.`,
  marketsStarted: (city: string, market: Record<string, MarketMode>) =>
    `${city}: стартовые рынки — ` + Object.entries(market).map(([r, m]) => `${peopleName(r)}: ${MODE_NAMES[m]}`).join(", ") + ".",
  proposalFailed: (city: string, pct: number) =>
    `Мастера ${city} рассмотрели предложение и не набрали нужного: «за» ${pct}% влияния. Порядок остался прежним, протокол пошёл на обёртку для пирожков.`,
  supplyChanged: (from: string, to: string, st: { ok: boolean; reason?: string; via?: string }) =>
    st.ok ? `Поставка из ${from} в ${to} идёт${st.via === "detour" ? " в обход, по чужим дорогам и с чужими анекдотами" : " по главной дороге"}.`
      : st.reason === "route" ? `Поставка из ${from} в ${to} остановлена: ни главной дороги, ни обхода. Караван стоит и делает вид, что так задумано.`
      : `Поставка из ${from} в ${to} остановлена: поставщику нечего везти, кроме извинений.`,
  routeBlocked: (a: string, b: string, reason: string) => `Дорога от ${a} до ${b} закрыта: ${reason}.`,
  supplyOrder: (city: string, reason: string) =>
    `В ${city} открыто поручение снабжения: ${reason}, а резерв уже не покрывает нужды. Герои, у кого есть телега и совесть, — к Мастерам.`,
  routeOpened: (a: string, b: string) => `Герой расчистил дорогу от ${a} до ${b}. Караваны снова ходят, жалуясь уже на погоду.`,
  goodsDelivered: (city: string, n: number) => `В ${city} доставлено ${n} товаров в резерв. Склад впервые за неделю сказал «спасибо».`,
};
