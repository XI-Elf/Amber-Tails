// Amber Tails diary and journal phrases — our own texts for the utg template engine (api/_lib/utg).
// Each key has several variants; one is picked at random. Syntax: see api/_lib/utg/templates.ts.
//   [Hero] — the hero (capital letter = capitalized), [hero|рд] — in the genitive, [нашёл|hero] — the verb agrees with the hero,
//   [coins] [монета|coins] — a number and a noun agreeing with it, [в|town] [town|пр] — a preposition that adapts (в/во, с/со, о/об).
// Words that are not externals must be in the dictionary: run `python3 scripts/build_lexicon.py` after editing.
//
// Externals (what the engine passes):
//   hero, mob, companion, actor, killer — beings (nouns with gender and animacy);
//   artifact, item, old — things; town — a city; coins, exp, level, energy, hp, power, value, count, price — numbers;
//   ability, title, book, page, rite, habit, option, card, slot, mtype, ctype, race, what — plain text.
// Restrictions (tags) a variant may require: hero:m / hero:f, race:<RACE>, companion, no-companion.

export const PHRASES: Record<string, (string | [string, string[]])[]> = {
  // ---------- birth, growth ----------
  HERO_BORN: [
    "[Hero], [race] родом из [town|рд], [проснулся|hero] с гудящей головой и твёрдым ощущением, что судьба [hero|дт] задолжала подвиг.",
    "[В|town] [town|пр] [родился|hero] [hero] — [race], пока без долгов, но с большими планами на чужие.",
    "[Hero] [вышел|hero] за ворота [town|рд], [вдохнул|hero] запах смолы и пемзы и [решил|hero], что пора становиться легендой.",
  ],
  LEVEL_UP: [
    "[Hero] [достиг|hero] [level]-го уровня! Здоровье восстановлено, получено очко способностей.",
    "[level]-й уровень! [Hero] чувствует, как [в|hero] [hero|пр] прибавилось и сил, и самомнения. Получено очко способностей.",
    "Янтарный дух ставит [hero|дт] отметку в книге судеб: [level]-й уровень. Раны затянулись, есть очко способностей.",
  ],
  PICK_ARCHETYPE: [
    "[Hero] [задумался|hero], кем быть дальше: рубакой, кудесником или словоблудом.",
    "Пора выбирать путь: [hero] [присматривается|hero] к рубакам, кудесникам и словоблудам.",
  ],
  PICK_CLASS: [
    "[Hero] [почувствовал|hero], что [готовый|hero|крприл] выбрать класс.",
    "Опыта накопилось достаточно: [hero] [решает|hero], каким мастером стать.",
  ],
  ARCHETYPE_CHOSEN: ["[Hero] [выбрал|hero] архетип «[title]».", "Отныне [hero] — «[title]». Так [решил|hero] [сам|hero]."],
  ARCHETYPE_CHOSEN_SPIRIT: ["[Hero] [выбрал|hero] архетип «[title]» по совету Янтарного духа.", "Янтарный дух подсказал [hero|дт] путь: «[title]»."],
  CLASS_CHOSEN: ["[Hero] [выбрал|hero] класс «[title]».", "[Hero] [стал|hero] мастером: класс «[title]»."],
  CLASS_CHOSEN_SPIRIT: ["[Hero] [выбрал|hero] класс «[title]» по совету Янтарного духа.", "По совету Янтарного духа [hero] [выбрал|hero] класс «[title]»."],
  ABILITY_LEARNED: [
    "[Hero] [освоил|hero] способность «[ability]».",
    "После долгих тренировок на пнях и прохожих [hero] [освоил|hero] способность «[ability]».",
  ],
  ABILITY_LEARNED_SPIRIT: [
    "[Hero] [освоил|hero] способность «[ability]» по совету Янтарного духа.",
    "Янтарный дух нашептал, и [hero] [освоил|hero] способность «[ability]».",
  ],
  ABILITY_UPGRADED: [
    "[Hero] [отточил|hero] способность «[ability]» до [level]-го уровня.",
    "Способность «[ability]» у [hero|рд] теперь [level]-го уровня. Прохожим стоит держаться подальше.",
  ],

  // ---------- companions ----------
  COMPANION_REPLACED: [
    "[Companion] [уступил|companion] место новому спутнику.",
    "[Companion] [собрал|companion] пожитки: у [hero|рд] новый спутник.",
  ],
  COMPANION_JOINED: [
    "[К|hero] [hero|дт] присоединился новый спутник — [companion] ([ctype]).",
    "Теперь [hero] путешествует не [один|hero]: [companion] ([ctype]) [увязался|companion] следом.",
    "[Companion] ([ctype]) [решил|companion], что [с|hero] [hero|тв] веселее. Похоже, [hero] не против.",
  ],
  COMPANION_DIED: [
    "[Companion] [погиб|companion], защищая [hero|вн].",
    "[Companion] [пал|companion] в бою, прикрыв [hero|вн] собой.",
  ],
  COMPANION_STAYS_IN_TOWN: [
    "[Companion] [решил|companion] остаться [в|town] [town|пр] и [покинул|companion] [hero|вн].",
    "[Companion] [нашёл|companion] [в|town] [town|пр] занятие поспокойнее и [распрощался|companion] [с|hero] [hero|тв].",
  ],
  COMPANION_RELEASED: [
    "[Companion] [отпущен|companion] на все четыре стороны.",
    "[Hero] [отпустил|hero] [companion|вн] на волю. Прощание вышло трогательным.",
  ],
  COMPANION_TO_CARD: [
    "[Companion] [ушёл|companion] в отгул и [превратился|companion] в карту призыва.",
  ],
  COMPANION_PARTS: [
    "От спутника остались ценные запчасти: [coins] [монета|coins|вн].",
    "[Hero] [сдал|hero] запчасти бывшего спутника старьёвщику за [coins] [монета|coins|вн].",
  ],
  COMPANION_COHERENCE: [
    "Слаженность [с|companion] [companion|тв]: [value].",
    "[Hero] и [companion] понимают друг друга всё лучше. Слаженность: [value].",
  ],
  COMPANION_EXORCISES: [
    "[Companion] [изгнал|companion] встречного: [mob].",
    "[Companion] [прогнал|companion] [mob|вн] одним грозным видом.",
  ],
  COMPANION_EATS: [
    "[Companion] [подкрепился|companion] трофеем (+[hp] здоровья).",
    "[Companion] [доел|companion] то, что осталось от врага (+[hp] здоровья).",
  ],
  COMPANION_FOOD: [
    "[Hero] [потратил|hero] [coins] [монета|coins|вн] на еду для [companion|рд].",
    "Прокорм [companion|рд] обошёлся в [coins] [монета|coins|вн].",
  ],
  COMPANION_STEALS: [
    "[Companion] [стащил|companion] у зевак [coins] [монета|coins|вн].",
    "Пока [hero] [глазел|hero] по сторонам, [companion] [обчистил|companion] пару карманов: [coins] [монета|coins|вн].",
  ],
  COMPANION_DRINKS: [
    "[Companion] [пропил|companion] [item|вн] из сумки.",
    "[Companion] [обменял|companion] [item|вн] из сумки на кружку смоляного эля.",
  ],
  COMPANION_HEAL_PAID: [
    "[Hero] [заплатил|hero] [coins] [монета|coins|вн] за лечение спутника ([companion] +[hp] здоровья).",
    "Лекарь латает [companion|вн] за [coins] [монета|coins|вн] (+[hp] здоровья).",
  ],
  COMPANION_WISDOM: [
    "[Companion] [поделился|companion] мудростью (+[exp] опыта).",
    "[Companion] [рассказал|companion] притчу о жадном облаке. [Hero] [задумался|hero] (+[exp] опыта).",
  ],
  COMPANION_CARRIES: [
    "[Companion] [перенёс|companion] [hero|вн] вперёд по дороге.",
    "[Hero] [проехался|hero] на [companion|пр] добрую версту.",
  ],
  COMPANION_TELEPORTS: [
    "[Companion] [отправил|companion] [hero|вн] пневмопочтой прямо к цели.",
    "Миг — и [companion] [перенёс|companion] [hero|вн] к концу пути.",
  ],
  GUILD_COMPANION_HEAL: ["Лекари гильдии подлатали [companion|вн]: +[hp] здоровья."],

  // ---------- loot and gear ----------
  EQUIP_LOOT: ["[Hero] [добыл|hero] артефакт: [artifact] ([slot], сила [power])."],
  EQUIP_LOOT_REPLACE: [
    "[Hero] [добыл|hero] артефакт: [artifact] ([slot], сила [power]) вместо «[old]».",
    "[Hero] [снял|hero] с поверженного врага [artifact|вн] ([slot], сила [power]), а «[old]» отправился в сумку.",
  ],
  EQUIP_QUEST: ["[Hero] [получил|hero] в награду [artifact|вн] ([slot], сила [power])."],
  EQUIP_QUEST_REPLACE: ["[Hero] [получил|hero] в награду [artifact|вн] ([slot], сила [power]) вместо «[old]»."],
  EQUIP_BUY: ["[Hero] [купил|hero] [artifact|вн] за [coins] [монета|coins|вн] ([slot], сила [power])."],
  EQUIP_BUY_REPLACE: ["[Hero] [купил|hero] [artifact|вн] за [coins] [монета|coins|вн] ([slot], сила [power]) вместо «[old]»."],
  EQUIP_HABIT: ["[Hero] [what] и [получил|hero] [artifact|вн] ([slot], сила [power])."],
  EQUIP_HABIT_REPLACE: ["[Hero] [what] и [получил|hero] [artifact|вн] ([slot], сила [power]) вместо «[old]»."],
  EQUIP_SMITH: ["[Hero] [получил|hero] у кузнеца [artifact|вн] ([slot], сила [power])."],
  EQUIP_SMITH_REPLACE: ["[Hero] [получил|hero] у кузнеца [artifact|вн] ([slot], сила [power]) вместо «[old]»."],
  EQUIP_KEEPER: ["[Hero] [получил|hero] от Янтарного духа [artifact|вн] ([slot], сила [power])."],
  EQUIP_KEEPER_REPLACE: ["[Hero] [получил|hero] от Янтарного духа [artifact|вн] ([slot], сила [power]) вместо «[old]»."],
  EQUIP_COMPANION: ["[Companion] [притащил|companion] [hero|дт] [artifact|вн] ([slot], сила [power])."],
  EQUIP_COMPANION_REPLACE: ["[Companion] [притащил|companion] [hero|дт] [artifact|вн] ([slot], сила [power]) вместо «[old]»."],
  LOOT_WORSE: [
    "[Hero] [добыл|hero] артефакт «[artifact]», но свой лучше. Пойдёт на продажу.",
    "Трофей — [artifact]. Хуже того, что уже есть, так что [hero] [убрал|hero] его в сумку на продажу.",
  ],
  ARTIFACT_BROKEN: [
    "В бою ломается [artifact]: сила упала до [power].",
    "[Artifact] [треснул|artifact] от удара. Сила теперь [power].",
  ],
  ITEM_FROM_MOB: [
    "С врага [hero] [снял|hero]: [item].",
    "В карманах [mob|рд] нашлось кое-что полезное: [item].",
    "[Hero] [обыскал|hero] [mob|вн] и [забрал|hero] [item|вн].",
  ],
  ITEM_FOUND: [
    "[Hero] [подобрал|hero] с земли: [item].",
    "У обочины [hero] [заметил|hero] [item|вн] и [прихватил|hero] с собой.",
  ],
  BAG_FULL: [
    "[Hero] [нашёл|hero] [item|вн], но сумка уже полна.",
    "[Item] так и [остался|item] лежать на дороге: в сумке [hero|рд] нет места.",
  ],
  POTION: [
    "[Hero] [выпил|hero] зелье и снова [бодрый|hero|крприл].",
    "[Hero] [осушил|hero] склянку с мутным зельем. Вкус ужасный, зато раны затянулись.",
  ],
  COLLECTION_PAGE: [
    "[Hero] [нашёл|hero] страницу из «[book]»: «[page]».",
    "Ветер принёс [hero|дт] обрывок книги «[book]»: «[page]».",
  ],

  // ---------- battle ----------
  BATTLE_START: [
    "На пути — [mob] ([mtype], ур. [level]). [Hero] вступает в бой!",
    "Из-за поворота [выскочил|mob] [mob] ([mtype], ур. [level]). [Hero] [схватился|hero] за оружие!",
    "[Hero] [наткнулся|hero] на [mob|вн] ([mtype], ур. [level]). Драки не избежать!",
  ],
  BATTLE_FIRST_STRIKE: [
    "[Hero] [сразил|hero] врага первым же ударом.",
    "Бой закончился, не успев начаться: [hero] [уложил|hero] [mob|вн] одним ударом.",
  ],
  BATTLE_PEACE: [
    "[Hero] и [mob] мирно расходятся: [habit] не ищет драки.",
    "[Hero] [кивнул|hero] [mob|дт], и они разошлись, не обнажая оружия.",
  ],
  BATTLE_FEAR: [
    "[Mob] [увидел|mob] [hero|вн] и в ужасе [удрал|mob], не дожидаясь боя.",
    "Завидев [hero|вн], [mob] [пустился|mob] наутёк.",
  ],
  BATTLE_AVOID: [
    "[Hero] [заметил|hero] издали [mob|вн] (ур. [level]) и благоразумно [обошёл|hero] стороной.",
    "[Mob] (ур. [level]) [hero|дт] не по зубам. [Hero] [свернул|hero] с тропы и [переждал|hero] в кустах.",
  ],
  BATTLE_FLEE: [
    "[Hero] [понял|hero], что [mob] не по зубам, и [сбежал|hero] с поля боя.",
    "[Hero] [отступил|hero]: [mob] [оказался|mob] слишком [сильный|mob|крприл].",
  ],
  BATTLE_CRIT_HABIT: ["[Actor] знает, куда бить: критический удар!", "[Actor] [ударил|actor] туда, где больнее всего!"],
  BATTLE_CRIT: ["[Actor] наносит критический удар!", "[Actor] [попал|actor] точно в уязвимое место!"],
  BATTLE_LAST_CHANCE: ["[Actor] чудом остаётся на ногах!", "[Actor] [устоял|actor] на последнем издыхании!"],
  BATTLE_ABILITY: ["[Actor] применяет «[ability]»: [value] урона."],
  BATTLE_SELF_HIT: ["[Actor] применяет «[ability]»: [value] урона врагу, [hp] себе."],
  BATTLE_RAGE: ["[Actor] впадает в ярость.", "[Actor] [рассвирепел|actor]."],
  BATTLE_SIDESTEP: ["[Actor] дезориентирует противника.", "[Actor] [сбил|actor] противника с толку."],
  BATTLE_STUN: ["[Actor] ошеломляет противника ([value] урона)."],
  BATTLE_REGEN: ["[Actor] восстанавливает [hp] здоровья.", "Раны [actor|рд] затягиваются: +[hp] здоровья."],
  BATTLE_FIREBALL: ["[Actor] устраивает огненный взрыв: [value] урона, противник горит."],
  BATTLE_POISON: ["[Actor] отравляет противника.", "[Actor] [выдохнул|actor] ядовитое облако."],
  BATTLE_VAMPIRE: ["[Actor] пьёт силы врага: [value] урона, +[hp] здоровья."],
  BATTLE_FREEZE: ["[Actor] замедляет противника."],
  BATTLE_SPEEDUP: ["[Actor] ускоряется."],
  BATTLE_LIGHTNING: ["[Actor] бьёт разрядом: [value] урона."],
  BATTLE_LIGHTNING_BURN: ["[Actor] бьёт разрядом ([value] урона), сгорает [item]."],
  BATTLE_VICTORY: [
    "Победа над врагом: [mob]. +[exp] опыта, +[coins] [монета|coins|вн].",
    "[Mob] [повержен|mob]! [Hero] [получил|hero] [exp] опыта и [coins] [монета|coins|вн].",
    "[Hero] [одолел|hero] [mob|вн]: +[exp] опыта, +[coins] [монета|coins|вн].",
  ],
  HERO_KILLED: [
    "[Killer] [оказался|killer] сильнее. [Hero] [пал|hero] в бою.",
    "[Hero] [пал|hero] в бою. [Killer] [остался|killer] на поле победителем.",
    "Последний удар [killer|рд] опрокинул [hero|вн] в пыль. [Hero] [погиб|hero].",
  ],
  REST: [
    "[Hero] [устроил|hero] привал, чтобы зализать раны.",
    "[Hero] [присел|hero] на тёплый камень и [перевязал|hero] раны.",
  ],
  REVIVE: [
    "[Hero] [очнулся|hero] и, отряхнувшись, [продолжил|hero] путь. Жизнь продолжается!",
    "[Hero] [открыл|hero] глаза, [пересчитал|hero] кости и [решил|hero], что ещё повоюет.",
  ],
  REVIVE_SPIRIT: [
    "Янтарный свет вернул [hero|вн] к жизни прямо на месте!",
    "Янтарный дух не позволил [hero|дт] долго лежать: [hero] снова на ногах!",
  ],

  // ---------- spirit and religion ----------
  RELIGION_PRAY: [
    "[Hero] [опустился|hero] на колени и молится Янтарному духу.",
    "[Hero] [сложил|hero] ладони и шепчет молитву Янтарному духу.",
  ],
  RELIGION_SACRIFICE: [
    "[Hero] приносит в жертву Янтарному духу часть добычи.",
    "[Hero] [сжёг|hero] на костре часть добычи во славу Янтарного духа.",
  ],
  RELIGION_INCENSE: ["[Hero] раскуривает благовония во славу Янтарного духа.", "[Hero] [зажёг|hero] смоляные благовония. Дым тянется к небу."],
  RELIGION_SYMBOLS: ["[Hero] выкладывает из камней священные символы.", "[Hero] [начертил|hero] на земле знак Янтарного духа."],
  RELIGION_MEDITATION: ["[Hero] погружается в медитацию.", "[Hero] [закрыл|hero] глаза и [слушает|hero] шёпот облаков."],
  RELIGION_DONE: ["[Hero] [закончил|hero] обряд ([rite]): +[exp] опыта, +[energy] силы."],
  RELIGION_DONE_GENEROUS: ["[Hero] [закончил|hero] обряд ([rite]), и Янтарный дух особенно щедр: +[exp] опыта, +[energy] силы."],
  SPIRIT_LIGHTNING: [
    "С неба ударил янтарный луч: [mob] теряет [value] здоровья!",
    "Янтарный дух метнул молнию в [mob|вн]: −[value] здоровья!",
  ],
  SPIRIT_HEAL: ["[Hero] чувствует тёплое сияние. Раны затянулись.", "Янтарное сияние окутало [hero|вн]. Раны затянулись."],
  SPIRIT_HEAL_COMPANION: ["Янтарный свет исцеляет [companion|вн]."],
  SPIRIT_GOLD: [
    "[Hero] [нашёл|hero] в кармане [coins] [монета|coins|вн], которых там точно не было.",
    "С неба упал кошелёк: [coins] [монета|coins|им]. [Hero] [решил|hero] не задавать вопросов.",
  ],

  // ---------- quests ----------
  QUEST_START: [
    "Новое задание: «[title]». [Hero] [отправился|hero] в путь.",
    "[Hero] [взялся|hero] за дело: «[title]».",
  ],
  QUEST_DONE: [
    "Задание «[title]» выполнено! +[exp] опыта.",
    "«[title]» — готово! [Hero] [набрался|hero] опыта: +[exp].",
  ],
  QUEST_REWARD_COINS: ["[What]. Награда: [coins] [монета|coins|им].", "[What]. В кошельке у [hero|рд] прибавилось [coins] [монета|coins|рд]."],
  QUEST_REWARD_ARTIFACT: ["[What]. Награда: [artifact].", "[What]. В награду [hero] [получил|hero] [artifact|вн]."],
  QUEST_NONE: ["[Hero] не [нашёл|hero] подходящего задания и пока [остался|hero] [в|town] [town|пр].",
    "Доска объявлений [town|рд] пуста. [Hero] [решил|hero] передохнуть."],
  QUEST_SPIRIT_CHOICE: ["Янтарный дух подсказал [hero|дт] иной путь: [option].", "[Hero] [прислушался|hero] к Янтарному духу и [выбрал|hero] иной путь: [option]."],

  // ---------- towns ----------
  TOWN_ENTER: [
    "[Hero] [добрался|hero] до [town|рд].",
    "[Hero] [прибыл|hero] в [town|вн]. Пахнет смолой и чужими деньгами.",
    "Ворота [town|рд] скрипнули: [hero] снова в городе.",
  ],
  TOWN_TAX: [
    "[В|town] [town|пр] действует пошлина: [hero] [отдал|hero] [coins] [монета|coins|вн].",
    "Таможенник [town|рд] облегчил кошелёк [hero|рд] на [coins] [монета|coins|вн].",
  ],
  TOWN_RESORT: ["Целебный воздух [town|рд] затянул все раны."],
  TOWN_HEAL: [
    "[Hero] [заплатил|hero] лекарю [coins] [монета|coins|вн] и [восстановил|hero] [hp] здоровья.",
    "Лекарь [town|рд] наложил швы за [coins] [монета|coins|вн] (+[hp] здоровья).",
  ],
  TOWN_BUY_WORSE: ["[Hero] [купил|hero] [artifact|вн] за [coins] [монета|coins|вн], но своё снаряжение оказалось лучше. Пойдёт на продажу."],
  TOWN_SHARPEN: ["[Hero] [отдал|hero] [coins] [монета|coins|вн] за заточку: [artifact] теперь сила [power]."],
  TOWN_REPAIR: ["[Hero] [починил|hero] [artifact|вн] за [coins] [монета|coins|вн]."],
  TOWN_TAVERN: [
    "[Hero] [прокутил|hero] [coins] [монета|coins|вн] в таверне. Ни о чём не жалеет.",
    "[Hero] [оставил|hero] в таверне [coins] [монета|coins|вн] и половину воспоминаний.",
  ],
  TOWN_TEACHER: ["[Hero] [заплатил|hero] учителю [coins] [монета|coins|вн] и [получил|hero] [exp] опыта."],
  TOWN_SELL: [
    "[Hero] [продал|hero] добычу ([count] шт.) за [coins] [монета|coins|вн].",
    "Старьёвщик [town|рд] забрал у [hero|рд] [count] шт. добра за [coins] [монета|coins|вн].",
  ],
  TOWN_IDLE: ["[Hero] в городе: [what]."],
  GUILD_ESCORT: ["Люди гильдии проводили [hero|вн] до [town|рд] безопасной дорогой.", "С провожатыми из гильдии [hero] быстро и без приключений [добрался|hero] до [town|рд]."],
  GUILD_TASK_BOARD: ["На доске заданий гильдии для [hero|рд] уже висит поручение.", "Гильдия не даёт [hero|дт] скучать: на доске новое поручение."],

  // ---------- habits: HABIT_<HONOR|PEACE>_<GOOD|BAD> is a deed (no subject), HABIT_EVENT* wrap it ----------
  HABIT_HONOR_GOOD: ["[помог|hero] путнику и [получил|hero] благодарность", "[вернул|hero] хозяину потерянный кошелёк", "[донёс|hero] старушке сундук до самого причала", "[заступился|hero] за юнгу, которого обижали матросы", "[помог|hero] старухе поднять корзину на верхний ярус"],
  HABIT_HONOR_BAD: ["[обманул|hero] простака", "[продал|hero] доверчивому шнырю дырявое ведро", "[выиграл|hero] в кости краплёными костями", "[стащил|hero] с лотка всё, что плохо лежало", "[продал|hero] фермеру «карту облачных кладов»"],
  HABIT_PEACE_GOOD: ["[помирил|hero] поссорившихся крестьян", "[уговорил|hero] двух громовщиков не драться", "[разнял|hero] сцепившихся торговок", "[помирил|hero] двух соседей, деливших межу", "[накормил|hero] голодного зверька и [отпустил|hero] восвояси"],
  HABIT_PEACE_BAD: ["[задирал|hero] прохожих и [отбирал|hero] у них мелочь", "[устроил|hero] драку у колодца", "[наподдал|hero] сборщику податей", "[затеял|hero] драку в портовом кабаке", "[распугал|hero] мирных путников, размахивая оружием"],
  HABIT_EVENT: ["[Hero] [what]."],
  HABIT_EVENT_COINS: ["[Hero] [what]: +[coins] [монета|coins|вн].", "[Hero] [what] и [заработал|hero] на этом [coins] [монета|coins|вн]."],
  HABIT_EVENT_EXP: ["[Hero] [what] и [набрался|hero] опыта (+[exp]).", "[Hero] [what]. Жизненный опыт не пропьёшь: +[exp] опыта."],
  HABIT_EVENT_ITEM: ["[Hero] [what] и [получил|hero] [artifact|вн]. Пойдёт на продажу.", "[Hero] [what], а в награду [получил|hero] [artifact|вн] — в сумку, на продажу."],

  // ---------- road flavor (a random one from time to time) ----------
  FLAVOR: [
    "[Hero] насвистывает песенку про трёх ежей.",
    "[Hero] [нашёл|hero] на тропе подкову и [загадал|hero] желание.",
    "[Hero] спорит с вороной о погоде. Ворона побеждает.",
    "[Hero] [остановился|hero] полюбоваться закатом цвета янтаря.",
    "[Hero] пересчитывает монеты. Опять не сходится.",
    "[Hero] делится сухарём с бродячим псом.",
    "[Hero] пишет на камне: «Здесь [был|hero] [hero]».",
    "[Hero] чувствует, что Янтарный дух за [ним|hero] присматривает.",
    "[Hero] [заблудился|hero], но делает вид, что так и задумано.",
    "Над головой [hero|рд] проплыл летучий остров. С него кто-то помахал рукой.",
    "[Hero] [поймал|hero] кусочек летучей пемзы и теперь не знает, куда его деть.",
    "Мимо прогрохотал живой громовой котёл. [Hero] на всякий случай [поздоровался|hero].",
    "[Hero] [наступил|hero] в лужу смолы и полчаса [отклеивал|hero] сапог.",
    "Облако над [hero|тв] подозрительно похоже на долговую расписку.",
    "[Hero] [прочитал|hero] на столбе объявление Туманной Канцелярии и ничего не [понял|hero].",
    "[Hero] [пожал|hero] руку придорожному пугалу. Пугало ответило тем же.",
    "Небо гудит перед грозой. [Hero] [прибавил|hero] шагу.",
    "[Hero] [подобрал|hero] ржавую шестерёнку: вдруг пригодится.",
    ["[Hero] [сочинил|hero] стишок про [companion|вн]. [Companion] не [оценил|companion].", ["companion"]],
    ["[Hero] и [companion] делят привал у костра.", ["companion"]],
    ["[Companion] [притащил|companion] откуда-то сушёную рыбу. Не спрашивай.", ["companion"]],
    ["[Hero] скучает без спутника.", ["no-companion"]],
    ["[Hero] [разговорился|hero] [сам|hero] с собой. Собеседник попался толковый.", ["no-companion"]],
    ["[Hero] поправляет капюшон: туманникам ветер в уши — как песня.", ["race:ELF"]],
    ["[Hero] [подтянул|hero] швы на запасной руке. Всё держится.", ["race:ORC"]],
    ["[Hero] [приценился|hero] к придорожному камню. Нет, не купят.", ["race:GOBLIN"]],
    ["[Hero] [постучал|hero] по скале и [прислушался|hero]: эта никуда не собирается лететь.", ["race:DWARF"]],
  ],
  FLAVOR_HABITS: ["[Hero], [honor] и [peace], шагает дальше."],

  // ---------- peoples of a city (api/_lib/race_relations.ts): [race] and [what] are peoples, plural, nominative ----------
  // tags: conflict (open conflict of the hero's people with this one), aggressive, warm, cold, arrogant, envious, contempt
  RACE_MEET: [
    "[Hero] [отметил|hero] в дневнике, что [в|town] [town|пр] живут [race]. Запись заняла больше времени, чем знакомство.",
    "[Hero] [кивнул|hero] местным: тут живут [race]. Местные кивнули в ответ и записали [hero|вн] в книгу приезжих.",
    ["[Hero] [заметил|hero] у ворот [town|рд] местных: [race]. Рука сама потянулась к оружию, но Канцелярия требует сначала заполнить бланк на неприязнь.", ["conflict", "cold"]],
    ["[Hero] [прошёл|hero] мимо трактира, где сидят [race], и [сделал|hero] вид, что никого не [заметил|hero]. Они сделали вид погромче.", ["conflict", "cold"]],
    ["[В|town] [town|пр] живут [race]. [Hero] [пересчитал|hero] их дважды и оба раза [насчитал|hero] многовато.", ["conflict", "cold"]],
    ["[Hero] [заметил|hero], что [в|town] [town|пр] полно местных: [race]. Старая вражда хрустнула суставами и попросила выйти на улицу.", ["conflict", "aggressive"]],
    ["[Hero] [поздоровался|hero] с местными — тут живут [race] — так громко, что половина рынка закрыла ставни. Это была вежливость. Почти.", ["conflict", "aggressive"]],
    ["[Hero] [размял|hero] кулаки при виде местных: [race]. Ничего личного, просто разминка перед обедом.", ["aggressive"]],
    ["[Hero] [поморщился|hero]: [в|town] [town|пр] живут [race]. Дым терпеть можно, а этих — только по справке.", ["cold"]],
    ["[Hero] [обошёл|hero] лавку, в которой торгуют [race], по самой длинной дуге, какую позволяет мостовая.", ["cold"]],
    ["[Hero] [посмотрел|hero] на местных — а местные тут [race] — как на кучу утиля без инвентарного номера.", ["cold", "contempt"]],
    ["[Hero] [предложил|hero] сдать местных, где живут [race], в утиль. Приёмщик отказался: не тот сорт.", ["cold", "contempt"]],
    ["[Hero] снисходительно [кивнул|hero]: [race] стараются, бедняги. Им простительно, они не виноваты, что они [race].", ["arrogant"]],
    ["[Hero] [объяснил|hero] местным, а местные тут [race], как правильно жить. Местные записали и тут же потеряли.", ["arrogant"]],
    ["[Hero] [покосился|hero] на верхние ярусы, где живут [race], и [решил|hero], что вовсе не завидует. Просто шея затекла.", ["envious"]],
    ["[Hero] [обрадовался|hero]: [в|town] [town|пр] живут [race], а значит, накормят, выслушают и, может быть, не обсчитают.", ["warm"]],
    ["[Hero] [выпил|hero] с местными — тут живут [race] — за дружбу народов. Счёт разделили по-дружески: весь на [hero|вн].", ["warm"]],
    ["[Hero] [похлопал|hero] по плечу кого-то из местных — тут живут [race] — и [похвалил|hero] за старание. Покровительственно, но от души.", ["warm", "arrogant"]],
  ],
  RACE_TENSION: [
    "На рынке [town|рд] [race] и [what] выясняли, кто первым занял очередь в Канцелярию. Выяснили все, кроме Канцелярии.",
    "[В|town] [town|пр] [race] опять подали жалобу на то, что [what] существуют. Жалобу приняли и подшили к прошлогодней.",
    "У причала [town|рд] [race] и [what] не поделили швартовый канат. Канат ушёл сам, обиженный.",
    "[Hero] [застал|hero] [в|town] [town|пр] драку: с одной стороны [race], с другой — [what]. Котёл на площади мурлыкал и болел за обе стороны сразу.",
    "Стража [town|рд] разняла очередную стычку: [race] опять что-то доказывали, [what] опять не поверили. Протокол составлен в трёх экземплярах.",
  ],

  // ---------- cards ----------
  CARD_DRAWN: ["Янтарному духу выпала карта «[card]».", "В колоде Янтарного духа новая карта: «[card]»."],
  CARD_LOST: ["Карта «[card]» пропала: в руке уже [count] [карта|count]."],
  CARD_WITH_HELP: ["Вместе с благословением выпала карта «[card]»."],
};
