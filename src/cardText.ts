// What a Keeper card does, shown in the hand and the encyclopedia.
// Wording follows The Tale card descriptions (the-tale/game/cards/effects.py, BSD-3-Clause),
// adapted to what the Amber Tails engine actually does with each effect.
import { CARDS, CLASS_LEVEL } from "../api/_lib/engine";

type When = string;
const T: Record<string, [string, When?]> = {
  AddGold: ["Герой получает монеты. Чем выше уровень героя и редкость карты, тем больше."],
  KeepersGoods: ["Герой получает монеты (пока в мире нет городов с производством, карта работает как кошель)."],
  AddExperience: ["Герой получает опыт: доля от опыта до следующего уровня, больше у редких карт."],
  GetArtifact: ["Герой получает случайный артефакт и сразу его надевает. У редких карт артефакт сильнее."],
  InstantMonsterKill: ["Мгновенно убивает монстра, с которым сражается герой.", "только в бою"],
  HealCompanion: ["Восстанавливает спутнику здоровье. Чем реже карта, тем сильнее лечение.", "нужен спутник"],
  GetCompanion: ["Герой получает нового спутника, редкость зависит от карты. Если спутник уже есть, он покинет героя."],
  ChangeHabit: ["Сдвигает одну из черт героя (честь или миролюбие) в случайную сторону."],
  AddCompanionExpirence: ["Увеличивает слаженность героя со спутником.", "нужен спутник"],
  ShortTeleport: ["Переносит героя вперёд на треть пути по заданию.", "только в пути"],
  LongTeleport: ["Переносит героя в конечную точку задания.", "только в пути"],
  SharpRandomArtifact: ["Улучшает случайный артефакт из экипировки героя."],
  RepairRandomArtifact: ["Чинит и немного усиливает случайный артефакт из экипировки героя."],
  UpgradeArtifact: ["Заметно усиливает случайный экипированный артефакт."],
  SharpAllArtifacts: ["Улучшает все артефакты из экипировки героя."],
  RepairAllArtifacts: ["Чинит и немного усиливает все артефакты из экипировки героя."],
  CancelQuest: ["Отменяет текущее задание героя, и он возвращается в город.", "нужно задание"],
  ResetAbilities: ["Сбрасывает все способности героя и возвращает очки, чтобы выбрать заново."],
  ChangeAbilitiesChoices: ["Меняет список способностей, которые предлагаются герою.", "нужно свободное очко"],
  ReleaseCompanion: ["Спутник героя навсегда покидает его.", "нужен спутник"],
  Regeneration: ["Полностью восстанавливает здоровье героя."],
  StopIdleness: ["Заставляет героя, отдыхающего в городе, сразу взять задание.", "только в городе"],
  GiveCommonCards: ["Даёт несколько карт обычной редкости."],
  ChangeRace: ["Меняет расу героя на выбранную. Уровень, способности и вещи остаются; религия, пришедшая со старой расой, меняется вместе с ней."],
  ChangeArchetype: ["Меняет архетип героя (Рубака, Кудесник, Словоблуд). Если класс уже выбран, он сбрасывается, и героя попросят выбрать новый."],
  ChangeClass: [`Меняет класс героя на другой из его архетипа, из тех, что подходят по способностям. Работает с ${CLASS_LEVEL}-го уровня; до тех пор карта лежит в руке.`],
};

export function cardText(id: number): { text: string; when?: string } {
  const c = CARDS[id];
  const d = c && T[c.effect];
  if (!d) return { text: "Карта связана с политикой, городами или гильдиями. Она заработает, когда в игре появится общий мир." };
  return { text: d[0], when: d[1] };
}

/** By card title, for the encyclopedia (lore JSON has no effect field). */
export function cardTextByTitle(title: string) {
  const i = CARDS.findIndex((c) => c.title === title);
  return i < 0 ? null : cardText(i);
}
