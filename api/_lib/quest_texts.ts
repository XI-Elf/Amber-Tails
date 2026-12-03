// Journal texts for quest chains (questgen message types). Our own wording, written as utg templates
// (api/_lib/utg/templates.ts): words decline and agree with the actors, e.g. «[Initiator] шепчет [hero|дт]».
// Externals: hero, initiator, receiver, antagonist (people, places or monsters of the quest), initiator_position,
// receiver_position, antagonist_position (their cities) and, for rewards, coins, artifact.
// Words that are not externals must be in the dictionary: run `npm run lexicon` after editing.
// A text may be a list: one variant is picked at random.
import { render, type Var } from "./speech.js";

type T = string | string[];
export const QUEST_TITLES: Record<string, string> = {
  spying: "Шпионаж: разузнать, что замышляет [receiver] из [receiver_position|рд]",
  hunt: "Охота в окрестностях [receiver_position|рд]",
  hometown: "Навестить родной город — [receiver_position]",
  search_smith: "Найти кузнеца: [receiver] из [receiver_position|рд]",
  delivery: "Доставка: посылка от [initiator|рд] для [receiver|рд] [в|receiver_position] [receiver_position|вн]",
  caravan: "Караван: сопроводить обоз [initiator|рд] до [receiver_position|рд]",
  collect_debt: "Вернуть долг: [receiver] из [receiver_position|рд] [задолжал|receiver] [initiator|дт]",
  help_friend: "Помочь соратнику: [receiver] из [receiver_position|рд]",
  interfere_enemy: "Навредить противнику: [receiver] из [receiver_position|рд]",
  help: "Помощь: [initiator] просит выручить [receiver|вн]",
  pilgrimage: "Паломничество в святой город — [receiver_position]",
};

export const QUEST_MESSAGES: Record<string, Record<string, T>> = {
  spying: {
    intro: ["[Initiator] шепчет [hero|дт]: «Разузнай, что затевает [receiver]. Заплачу, как договаривались».",
      "[Initiator] [отвёл|initiator] [hero|вн] в сторонку: «Присмотри за [receiver|тв]. Только тихо»."],
    arrived_to_target: "[Hero] [прибыл|hero] [в|receiver_position] [receiver_position|вн] и присматривается к делам [receiver|рд].",
    start_spying: "[Hero] [натянул|hero] капюшон пониже и [начал|hero] слежку.",
    start_open_up: "[Hero] [решил|hero] не прятаться и идёт прямо к [receiver|дт].",
    success_spying: "Слежка проходит гладко: сведения о [receiver|пр] аккуратно записаны.",
    witness: "Кто-то из людей [receiver|рд] заметил чужака у дверей!",
    witness_fight: "[Hero] [бросился|hero] за свидетелем, пока тот не поднял шум.",
    witness_failed: "Свидетель скрылся в толпе. Задание провалено.",
    go_report_data: "[Hero] [вернулся|hero] [в|initiator_position] [initiator_position|вн] с ценными сведениями.",
    go_blackmail: "[Hero] прикидывает, сколько [receiver] заплатит за молчание.",
    open_up: "[Hero] [рассказал|hero] [receiver|дт] всё о слежке.",
    move_to_report_lie: "[Receiver] диктует [hero|дт] складную ложь для заказчика.",
  },
  caravan: {
    intro: "[Initiator] нанимает [hero|вн] охранять обоз, идущий [в|receiver_position] [receiver_position|вн].",
    first_moving: "Обоз скрипит по дороге, [hero] шагает рядом с повозками.",
    choose_defence: "[Hero] [решил|hero] честно стеречь груз.",
    choose_attack: "[Hero] присматривается к грузу: на чёрном рынке [antagonist_position|рд] за него дадут немало.",
    defence: "На обоз нападают! [Hero] [встал|hero] на защиту.",
    attack: "[Hero] [завёл|hero] обоз в засаду и [сам|hero] [напал|hero] на охрану.",
    start_run: "Груз захвачен, [hero] уходит с добычей.",
    fight: "Погоня! [Hero] отбивается от охранников обоза.",
    start_hide: "[Hero] [ушёл|hero] от погони и [спрятался|hero].",
    hide: "[Hero] отсиживается в укрытии, пока шум не стихнет.",
    finish_defence_failed: "Обоз разграблен, [hero] не [смог|hero] его отстоять.",
    finish_attack_failed: "Охрана отбила груз, грабёж не удался.",
  },
  delivery: {
    intro: "[Initiator] вручает [hero|дт] запечатанную посылку для [receiver|рд] из [receiver_position|рд].",
    start_delivery: "[Hero] [пообещал|hero] доставить посылку в целости.",
    start_steal: "[Hero] [решил|hero], что скупщик [antagonist] заплатит за посылку больше.",
    start_fake: "[Hero] [подменил|hero] письмо в посылке на подделку.",
    delivery_stealed: "На привале посылку стащили! [Hero] [кинулся|hero] следом.",
    fight_thief: "[Hero] [настиг|hero] вора.",
    delivery_returned: "Посылка снова у [hero|рд].",
    finish_fight_for_stealed__hero_died: "Вор ушёл вместе с посылкой. Доставка сорвана.",
  },
  collect_debt: {
    intro: "[Initiator] просит [hero|вн] вытрясти долг из [receiver|рд].",
    move_to_receiver: "[Hero] [нашёл|hero] должника — [receiver|вн] — [в|receiver_position] [receiver_position|пр].",
    attack: "[Hero] выбивает долг силой, на шум сбегаются подручные должника.",
    attack_successed: "Подручные разбежались, [receiver] отсчитывает монеты.",
    attack_failed: "[Hero] не [справился|hero] с подручными должника.",
    finish_attack_failed: "Долг остался невыплаченным.",
    before_help: "[Receiver] обещает расплатиться, если [hero] поможет с одним делом.",
    after_successed_help: "Дело сделано, и [receiver] честно отдаёт долг.",
    after_failed_help: "Помощь не удалась, и [receiver] отказывается платить. Придётся по-плохому.",
  },
  help: {
    intro: "[Initiator] просит [hero|вн] выручить [receiver|вн] из беды.",
    before_help: "[Hero] [отправился|hero] к [receiver|дт].",
    after_successed_help: "[Receiver] [спасён|receiver], можно возвращаться к [initiator|дт].",
  },
  help_friend: {
    intro: "[Hero] [вспомнил|hero], что давно не [навещал|hero] соратника — [receiver|вн].",
    before_help: "[Receiver] радостно встречает [hero|вн] и просит о помощи.",
    after_help: "Соратнику помогли, [hero] возвращается к [receiver|дт].",
  },
  interfere_enemy: {
    intro: "[Hero] [узнал|hero], что у давнего противника — [receiver|рд] — есть недоброжелатели.",
    after_interfere: "[Receiver] изрядно [получил|receiver] по заслугам.",
  },
  search_smith: {
    intro: "Снаряжение поистрепалось: [hero] идёт к кузнецу — [receiver|дт] — [в|receiver_position] [receiver_position|вн].",
    start_quest: "Денег не хватает, но [receiver] [готовый|receiver|крприл] работать за услугу.",
    quest_successed: "Услуга оказана, кузнец берётся за работу.",
    quest_failed: "Услуга не удалась, кузнец разводит руками.",
  },
  hometown: {
    intro: "[Hero] [заскучал|hero] по родному городу и [решил|hero] навестить [receiver_position|вн].",
    drunk_song: "[Hero] горланит в кабаке песню про утонувшее облако.",
    stagger_streets: "[Hero] шатается по улицам детства.",
    chatting: "[Hero] болтает со старыми приятелями.",
    search_old_friends: "[Hero] разыскивает друзей юности.",
    remember_names: "[Hero] мучительно вспоминает, как звали соседей.",
  },
  pilgrimage: {
    intro: "[Hero] [отправился|hero] в паломничество [в|receiver_position] [receiver_position|вн].",
    speak_with_guru: "[Hero] внимает речам местного мудреца.",
    stagger_holy_streets: "[Hero] бродит по святым улицам и молчит.",
  },
  hunt: {
    intro: "[Hero] [решил|hero] поохотиться в окрестностях [receiver_position|рд].",
    move_to_hunt: "[Hero] идёт в охотничьи угодья.",
    start_track: "[Hero] [взял|hero] след.",
    fight: "Добыча найдена!",
    return_with_prey: "[Hero] несёт добычу на продажу.",
  },
};

/** finish rewards: what the hero did; money or the artifact is appended */
export const REWARD_TEXTS: Record<string, Record<string, string>> = {
  spying: { report_data: "[Hero] [передал|hero] сведения [initiator|дт]", blackmail_finish: "[Receiver] платит [hero|дт] за молчание",
    open_up_finish: "[Receiver] благодарит [hero|вн] за честность", open_up_lying: "[Initiator] верит выдумке и платит [hero|дт]" },
  caravan: { finish_defence: "Обоз в целости прибыл [в|receiver_position] [receiver_position|вн]", finish_attack: "Награбленное продано на чёрном рынке [antagonist_position|рд]" },
  delivery: { finish_delivery: "[Receiver] [получил|receiver] посылку", finish_fake_delivery: "[Receiver] [получил|receiver] подделку и ничего не подозревает",
    finish_steal: "Скупщик [antagonist] забирает посылку" },
  collect_debt: { finish_attack_successed: "[Initiator] [получил|initiator] свой долг", finish_help: "[Initiator] [получил|initiator] свой долг" },
  help: { finish_successed: "[Initiator] благодарит [hero|вн]", finish_failed: "[Initiator] утешает [hero|вн]" },
  help_friend: { finish_meeting: "Соратник — [receiver] — благодарит [hero|вн]" },
  interfere_enemy: { finish: "Противник наказан" },
  hometown: { finish: "[Hero] [покинул|hero] [receiver_position|вн] с тёплым чувством" },
  pilgrimage: { finish: "Паломничество окончено" },
  hunt: { sell_prey: "[Hero] [продал|hero] добычу [в|receiver_position] [receiver_position|пр]" },
};

/** choices: [what the hero is going to do, the variant a player can pick] */
export const OPTION_TEXTS: Record<string, Record<string, [string, string]>> = {
  spying: { spy: ["шпионить честно", "шпионить честно"], blackmail: ["собрать компромат для шантажа", "шантажировать"],
    open_up: ["раскрыться перед целью", "раскрыться перед целью"] },
  caravan: { jump_defence: ["охранять караван", "охранять караван"], jump_attack: ["ограбить караван", "ограбить караван"] },
  delivery: { delivery: ["доставить посылку", "доставить посылку"], steal: ["продать посылку скупщику", "украсть посылку"],
    fake: ["подделать письмо", "подделать письмо"], dummy_lie: ["подумать о подделке", "подумать о подделке"] },
  collect_debt: { attack: ["выбить долг силой", "выбить долг силой"], help: ["помочь должнику", "помочь должнику"] },
};

export const UPGRADE_TEXTS: Record<string, string> = {
  buy: "[Hero] [купил|hero] у кузнеца [artifact|вн] за [coins] [монета|coins|вн].",
  sharp: "Кузнец затачивает [artifact|вн] за [coins] [монета|coins|вн].",
  repair: "Кузнец чинит [artifact|вн] за [coins] [монета|coins|вн].",
  fail: "[Hero] [заплатил|hero] кузнецу [coins] [монета|coins|вн], но подходящей вещи не нашлось.",
  free_buy: "В благодарность кузнец дарит [hero|дт] [artifact|вн].",
  free_sharp: "В благодарность кузнец затачивает [artifact|вн].",
  free_repair: "В благодарность кузнец чинит [artifact|вн].",
  free_fail: "Кузнец хотел отблагодарить [hero|вн], но не нашёл подходящей вещи.",
};

/** a random variant of the text with its words declined (a missing actor is «незнакомец», a missing city «город») */
export function fill(text: T, subst: Record<string, Var | undefined>, rnd = Math.random): string {
  const s = Array.isArray(text) ? text[Math.floor(rnd() * text.length)] : text;
  return render(s, subst);
}
