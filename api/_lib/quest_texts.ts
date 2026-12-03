// Journal texts for quest chains (questgen message types). Our own wording; The Tale generated these with its
// text generator from per-quest templates, and the same message keys are kept so a template engine can take over.
// Placeholders: {hero} {initiator} {receiver} {antagonist} {initiator_position} {receiver_position} {antagonist_position}
// and, for rewards, {coins} {artifact}. A text may be a list: one variant is picked at random.

type T = string | string[];
export const QUEST_TITLES: Record<string, string> = {
  spying: "Шпионаж: разузнать, что замышляет {receiver} из города {receiver_position}",
  hunt: "Охота в окрестностях города {receiver_position}",
  hometown: "Навестить родной город {receiver_position}",
  search_smith: "Найти кузнеца: {receiver} из города {receiver_position}",
  delivery: "Доставка: посылка от {initiator} для {receiver} в город {receiver_position}",
  caravan: "Караван: сопроводить обоз {initiator} до города {receiver_position}",
  collect_debt: "Вернуть долг: {receiver} из города {receiver_position} задолжал {initiator}",
  help_friend: "Помочь соратнику: {receiver} из города {receiver_position}",
  interfere_enemy: "Навредить противнику: {receiver} из города {receiver_position}",
  help: "Помощь: {initiator} просит выручить {receiver}",
  pilgrimage: "Паломничество в святой город {receiver_position}",
};

export const QUEST_MESSAGES: Record<string, Record<string, T>> = {
  spying: {
    intro: "{initiator} шепчет {hero}: «Разузнай, что затевает {receiver}. Заплачу, как договаривались».",
    arrived_to_target: "{hero} прибывает в город {receiver_position} и присматривается к делам {receiver}.",
    start_spying: "{hero} натягивает капюшон пониже и начинает слежку.",
    start_open_up: "{hero} решает не прятаться и идёт прямо к {receiver}.",
    success_spying: "Слежка проходит гладко: сведения о {receiver} аккуратно записаны.",
    witness: "Кто-то из людей {receiver} заметил чужака у дверей!",
    witness_fight: "{hero} бросается за свидетелем, пока тот не поднял шум.",
    witness_failed: "Свидетель скрылся в толпе. Задание провалено.",
    go_report_data: "{hero} возвращается в город {initiator_position} с ценными сведениями.",
    go_blackmail: "{hero} прикидывает, сколько {receiver} заплатит за молчание.",
    open_up: "{hero} рассказывает {receiver} всё о слежке.",
    move_to_report_lie: "{receiver} диктует {hero} складную ложь для заказчика.",
  },
  caravan: {
    intro: "{initiator} нанимает {hero} охранять обоз, идущий в город {receiver_position}.",
    first_moving: "Обоз скрипит по дороге, {hero} шагает рядом с повозками.",
    choose_defence: "{hero} решает честно стеречь груз.",
    choose_attack: "{hero} присматривается к грузу: на чёрном рынке города {antagonist_position} за него дадут немало.",
    defence: "На обоз нападают! {hero} встаёт на защиту.",
    attack: "{hero} ведёт обоз в засаду и сам нападает на охрану.",
    start_run: "Груз захвачен, {hero} уходит с добычей.",
    fight: "Погоня! {hero} отбивается от охранников обоза.",
    start_hide: "{hero} уходит от погони и прячется.",
    hide: "{hero} отсиживается в укрытии, пока шум не стихнет.",
    finish_defence_failed: "Обоз разграблен, {hero} не смог его отстоять.",
    finish_attack_failed: "Охрана отбила груз, грабёж не удался.",
  },
  delivery: {
    intro: "{initiator} вручает {hero} запечатанную посылку для {receiver} из города {receiver_position}.",
    start_delivery: "{hero} обещает доставить посылку в целости.",
    start_steal: "{hero} решает, что скупщик {antagonist} заплатит за посылку больше.",
    start_fake: "{hero} подменяет письмо в посылке на подделку.",
    delivery_stealed: "На привале посылку стащили! {hero} кидается следом.",
    fight_thief: "{hero} настигает вора.",
    delivery_returned: "Посылка снова у {hero}.",
    finish_fight_for_stealed__hero_died: "Вор ушёл вместе с посылкой. Доставка сорвана.",
  },
  collect_debt: {
    intro: "{initiator} просит {hero} вытрясти долг из {receiver}.",
    move_to_receiver: "{hero} находит должника {receiver} в городе {receiver_position}.",
    attack: "{hero} выбивает долг силой, на шум сбегаются подручные должника.",
    attack_successed: "Подручные разбежались, {receiver} отсчитывает монеты.",
    attack_failed: "{hero} не справился с подручными должника.",
    finish_attack_failed: "Долг остался невыплаченным.",
    before_help: "{receiver} обещает расплатиться, если {hero} поможет с одним делом.",
    after_successed_help: "Дело сделано, и {receiver} честно отдаёт долг.",
    after_failed_help: "Помощь не удалась, и {receiver} отказывается платить. Придётся по-плохому.",
  },
  help: {
    intro: "{initiator} просит {hero} выручить {receiver} из беды.",
    before_help: "{hero} отправляется к {receiver}.",
    after_successed_help: "{receiver} спасён, можно возвращаться к {initiator}.",
  },
  help_friend: {
    intro: "{hero} вспоминает, что давно не навещал соратника {receiver}.",
    before_help: "{receiver} радостно встречает {hero} и просит о помощи.",
    after_help: "Соратнику помогли, {hero} возвращается к {receiver}.",
  },
  interfere_enemy: {
    intro: "{hero} узнаёт, что у давнего противника {receiver} есть недоброжелатели.",
    after_interfere: "Противнику {receiver} изрядно досталось.",
  },
  search_smith: {
    intro: "Снаряжение поистрепалось: {hero} идёт к кузнецу {receiver} в город {receiver_position}.",
    start_quest: "Денег не хватает, но {receiver} готов работать за услугу.",
    quest_successed: "Услуга оказана, кузнец берётся за работу.",
    quest_failed: "Услуга не удалась, кузнец разводит руками.",
  },
  hometown: {
    intro: "{hero} заскучал по родному городу {receiver_position} и решил его навестить.",
    drunk_song: "{hero} горланит в кабаке песню про утонувшее облако.",
    stagger_streets: "{hero} шатается по улицам детства.",
    chatting: "{hero} болтает со старыми приятелями.",
    search_old_friends: "{hero} разыскивает друзей юности.",
    remember_names: "{hero} мучительно вспоминает, как звали соседей.",
  },
  pilgrimage: {
    intro: "{hero} отправляется в паломничество в святой город {receiver_position}.",
    speak_with_guru: "{hero} внимает речам местного мудреца.",
    stagger_holy_streets: "{hero} бродит по святым улицам и молчит.",
  },
  hunt: {
    intro: "{hero} решает поохотиться в окрестностях города {receiver_position}.",
    move_to_hunt: "{hero} идёт в охотничьи угодья.",
    start_track: "{hero} берёт след.",
    fight: "Добыча найдена!",
    return_with_prey: "{hero} несёт добычу на продажу.",
  },
};

/** finish rewards: what the hero did; money or the artifact is appended */
export const REWARD_TEXTS: Record<string, Record<string, string>> = {
  spying: { report_data: "{hero} передаёт сведения {initiator}", blackmail_finish: "{receiver} платит {hero} за молчание",
    open_up_finish: "{receiver} благодарит {hero} за честность", open_up_lying: "{initiator} верит выдумке и платит {hero}" },
  caravan: { finish_defence: "Обоз в целости прибыл в город {receiver_position}", finish_attack: "Награбленное продано на чёрном рынке города {antagonist_position}" },
  delivery: { finish_delivery: "{receiver} получает посылку", finish_fake_delivery: "{receiver} получает подделку и ничего не подозревает",
    finish_steal: "Скупщик {antagonist} забирает посылку" },
  collect_debt: { finish_attack_successed: "{initiator} получает свой долг", finish_help: "{initiator} получает свой долг" },
  help: { finish_successed: "{initiator} благодарит {hero}", finish_failed: "{initiator} утешает {hero}" },
  help_friend: { finish_meeting: "Соратник {receiver} благодарит {hero}" },
  interfere_enemy: { finish: "Противник наказан" },
  hometown: { finish: "{hero} покидает город {receiver_position} с тёплым чувством" },
  pilgrimage: { finish: "Паломничество окончено" },
  hunt: { sell_prey: "{hero} продаёт добычу в городе {receiver_position}" },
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
  buy: "{hero} покупает у кузнеца {artifact} за {coins} зол.",
  sharp: "Кузнец затачивает {artifact} за {coins} зол.",
  repair: "Кузнец чинит {artifact} за {coins} зол.",
  fail: "{hero} платит кузнецу {coins} зол., но подходящей вещи не нашлось.",
  free_buy: "В благодарность кузнец дарит {hero} {artifact}.",
  free_sharp: "В благодарность кузнец затачивает {artifact}.",
  free_repair: "В благодарность кузнец чинит {artifact}.",
  free_fail: "Кузнец хотел отблагодарить {hero}, но не нашёл подходящей вещи.",
};

export function fill(text: T, subst: Record<string, string | number | undefined>, rnd = Math.random): string {
  const s = Array.isArray(text) ? text[Math.floor(rnd() * text.length)] : text;
  return s.replace(/\{(\w+)\}/g, (m, k) => (subst[k] !== undefined ? String(subst[k]) : m.includes("position") ? "городе" : "кто-то"));
}
