// What a Keeper card does, shown in the hand and the encyclopedia.
// Wording follows The Tale card descriptions (the-tale/game/cards/effects.py, BSD-3-Clause), but each line says
// what the Amber Tails engine really does (api/_lib/engine.ts useCard), with the numbers that engine uses.
import { CARDS, CLASS_LEVEL, cardExpAt, cardGoldAt, cardInvMod, cardMod, CARD_MAX_POWER, habitCardAmount, TOP_CARD_POINTS_BONUS, GIVE_COMMON_CARDS, HABIT_LIMIT, MAX_CARDS, STASH_MAX } from "../api/_lib/engine";

const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU");
const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
const COMPANION_RARITY = ["обычного", "необычного", "редкого", "эпического", "легендарного"];
const ARTIFACT_RARITY = ["", "обычный", "редкий", "эпический"];
const RISK_NOTE = "Риск меняется ровно на одну ступень, выбранную при применении (выше: больше денег и опыта за задания, отдых позже; ниже: наоборот).";

type Describe = (args: string, level?: number, rarity?: number) => [string, string?];
const T: Record<string, Describe> = {
  AddGold: (a, lvl) => [`Герой получает монеты${lvl ? `: ${fmt(cardGoldAt(lvl, a))} зол. на ${lvl}-м уровне` : ""}. Сумма растёт с уровнем героя и редкостью карты (×${+cardMod(a, 1).toFixed(1)} от обычной).`],
  KeepersGoods: (a) => [`Добавляет ${fmt(cardMod(a, 1))} ед. товаров на склад города, где сейчас герой. Город растёт, когда товаров набирается достаточно. Золота герою карта не даёт.`],
  AddExperience: (a, lvl) => [`За текущее задание герой получит на ${lvl ? fmt(cardExpAt(lvl, a)) + " опыта" : "долю опыта"} больше${lvl ? "" : " (чем выше редкость, тем больше)"}.`, "нужно задание"],
  GetArtifact: (a) => {
    const type = Number(/type=(\d+)/.exec(a)?.[1] ?? 1);
    return type === 0
      ? ["Кладёт в сумку героя случайный предмет, его можно продать. Не надевается.", "нужно место в сумке"]
      : [`Герой получает ${ARTIFACT_RARITY[type]} артефакт и сразу надевает. Сила выше, чем у вещи в этом слоте.`];
  },
  InstantMonsterKill: () => ["Мгновенно убивает монстра, с которым сражается герой.", "только в бою"],
  HealCompanion: (a) => [`Восстанавливает спутнику ${fmt(cardMod(a, 15))} здоровья (не выше максимума).`, "нужен спутник"],
  // rarity comes from the card itself, as in engine useCard (giveCompanion(h, t, c.rarity, …))
  GetCompanion: (_a, _l, r) => [`Герой получает ${COMPANION_RARITY[Math.min(4, r ?? 0)]} спутника. Если спутник уже есть, новый заменяет его.`],
  ChangeHabit: (a) => [`Сдвигает черту характера на ${habitCardAmount(a)}: игрок выбирает честь или миролюбие и сторону, плюс или минус. Сдвиг точный, способности и вещи его не меняют. Предел шкалы ±${HABIT_LIMIT}.`],
  AddCompanionExpirence: (a) => [`Даёт спутнику ${fmt(cardMod(a, 10))} опыта слаженности. Очко слаженности стоит столько опыта, сколько очков уже накоплено, плюс один. Максимум 100.`, "нужен спутник"],
  ShortTeleport: () => ["Переносит героя вперёд на треть текущего участка пути, но не дальше его конца. На обратном пути ведёт сразу в город.", "только в пути"],
  LongTeleport: () => ["Переносит героя в конец текущего участка пути, к ближайшей точке задания. На обратном пути ведёт сразу в город.", "только в пути"],
  SharpRandomArtifact: () => ["Случайный артефакт из экипировки получает +1 к силе. Максимальная прочность при этом падает на 4%."],
  SharpAllArtifacts: () => ["Каждый надетый артефакт получает +1 к силе. Максимальная прочность каждого падает на 4%."],
  RepairRandomArtifact: () => ["Полностью чинит случайный надетый артефакт. Силу не меняет.", "нужен изношенный артефакт"],
  RepairAllArtifacts: () => ["Полностью чинит все надетые артефакты. Силу не меняет.", "нужен изношенный артефакт"],
  UpgradeArtifact: () => ["Повышает редкость случайного надетого артефакта на ступень (обычный, редкий, эпический). Сила не падает. Эпические не подходят."],
  CancelQuest: () => ["Отменяет текущее задание, бой прекращается, герой идёт в город.", "нужно задание"],
  ResetAbilities: () => ["Сбрасывает все способности героя и возвращает очки, чтобы выбрать заново."],
  ChangeAbilitiesChoices: () => ["Меняет список способностей, которые предлагаются герою.", "нужно свободное очко"],
  ReleaseCompanion: () => ["Спутник героя навсегда уходит.", "нужен спутник"],
  FreezeCompanion: () => ["Спутник уходит и возвращается картой «спутник» его редкости. Слаженность не сохраняется.", "нужен спутник"],
  Regeneration: () => ["Полностью восстанавливает здоровье героя."],
  StopIdleness: () => ["Полностью лечит героя в городе и сразу отправляет его на новое задание.", "только в городе"],
  GiveCommonCards: (a, _l, r) => [`Даёт ${GIVE_COMMON_CARDS[r ?? 0] ?? Math.ceil(cardMod(a, 1))} обычных карт. Что не влезет в руку (${MAX_CARDS}), ждёт в сховище (${STASH_MAX}); сверх этого пропадёт.`],
  ChangeItemOfExpenditure: () => ["Меняет цель, на которую герой копит деньги. Цель выбирает игрок."],
  ChangePreference: () => [`Меняет одно предпочтение героя: игрок выбирает какое и на что. ${RISK_NOTE}`],
  ChangeHistory: () => ["Меняет случайную сторону прошлого героя (воспитание, возраст смерти или первую смерть) на другой вариант."],
  GiveStability: (a) => [`Повышает стабильность города героя на ${pct(cardMod(a, 0.01))}. Эффект держится 15 дней.`],
  AddPoliticPower: (a) => [`За текущее задание влияние героя на город или жителя вырастет на ${fmt(Math.ceil(cardInvMod(a, CARD_MAX_POWER)))} очков.`, "нужно задание"],
  QuestForPlace: () => ["Отменяет текущее задание и даёт новое: помочь или навредить городу. Город и сторону выбирает игрок."],
  QuestForPerson: () => ["Отменяет текущее задание и даёт новое: помочь жителю или навредить ему. Жителя и сторону выбирает игрок."],
  QuestForEmissary: () => ["Даёт задание эмиссара гильдии: помочь или навредить. Эмиссара и сторону выбирает игрок.", "нужна гильдия"],
  CreateClan: () => ["Основывает гильдию, герой становится её главой. Название и аббревиатуру вводит игрок.", "нужно не состоять в гильдии"],
  AddClansPoints: (a) => [`Гильдия героя получает ${fmt(Math.ceil(cardInvMod(a, TOP_CARD_POINTS_BONUS)))} очков действия.`, "нужна гильдия"],
  ChangeRace: () => ["Меняет расу героя на выбранную. Уровень, способности и вещи остаются; религия, пришедшая со старой расой, меняется вместе с ней."],
  ChangeArchetype: () => ["Меняет архетип героя (Рубака, Кудесник, Словоблуд). Если класс уже выбран, он сбрасывается, и героя попросят выбрать новый."],
  ChangeClass: () => [`Меняет класс героя на другой из его архетипа, из тех, что подходят по способностям. Работает с ${CLASS_LEVEL}-го уровня; до тех пор карта лежит в руке.`],
};

/** `level` is the hero's level: with it gold and experience show real numbers */
export function cardText(id: number, level?: number): { text: string; when?: string } {
  const c = CARDS[id];
  const d = c && T[c.effect];
  if (!d) return { text: "Эта карта пока не работает." };
  const [text, when] = d(c.args, level, c.rarity);
  return { text, when };
}

/** By card title, for the encyclopedia (lore JSON has no effect field). */
export function cardTextByTitle(title: string) {
  const i = CARDS.findIndex((c) => c.title === title);
  return i < 0 ? null : cardText(i);
}
