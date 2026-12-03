"""Build engine data (api/_lib/tale.ts) and encyclopedia JSON (public/lore/*.json)
from data/the-tale (extracted by scripts/extract_the_tale.py). BSD-3-Clause source, see NOTICE.md."""
import csv, json, os, re
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(root, 'data', 'the-tale')
def J(p): return json.load(open(os.path.join(D, p), encoding='utf-8'))
def C(p): return list(csv.DictReader(open(os.path.join(D, 'raw', 'lore', p), encoding='utf-8')))
def split(s): return [x.strip() for x in (s or '').split(',') if x.strip() and x.strip() != 'нет']

# ---- abilities (hero + monster) ----
abil = {}
for a in J('hero_abilities.json'):
    params = {k: v for k, v in a.items() if k.isupper() and k not in ('NAME', 'DESCRIPTION', 'TYPE', 'ACTIVATION_TYPE', 'LOGIC_TYPE', 'AVAILABILITY', 'PRIORITY', 'MAX_LEVEL', 'HAS_DAMAGE', 'EFFECT_TYPE', 'MODIFIER_TYPE', 'BEING_TYPES')
              and not isinstance(v, dict)}
    pr = a.get('PRIORITY')
    abil[a['id']] = {
        'name': a['NAME'], 'type': a.get('TYPE') or 'COMPANION', 'active': a.get('ACTIVATION_TYPE') == 'ACTIVE',
        'avail': a.get('AVAILABILITY') or 'FOR_ALL', 'priority': pr if isinstance(pr, list) else [10] * 5,
        'maxLevel': a.get('MAX_LEVEL') if isinstance(a.get('MAX_LEVEL'), int) else 5,
        'desc': a.get('DESCRIPTION') if isinstance(a.get('DESCRIPTION'), str) else '', 'params': params,
    }
abil['CHARGE']['priority'] = [10]
by_name = {v['name'].lower(): k for k, v in abil.items()}

# ---- mobs (with abilities) and artifacts ----
SLOTS = ['основная рука','вторая рука','шлем','наплечники','доспех','перчатки','плащ','штаны','обувь','кольцо','амулет']
arts = [a for a in C('artifacts.csv') if a['Тип'] in SLOTS]
POW = {'физическая': 1.0, 'ближе к физике': 0.75, 'равновесие': 0.5, 'ближе к магии': 0.25, 'магическая': 0.0}
by_mob = {}
for i, a in enumerate(arts):
    for m in split(a['Монстры']): by_mob.setdefault(m.lower(), []).append(i)
mobs = []
for m in C('mobs.csv'):
    ab = [by_name[x.lower()] for x in split(m['Способности']) if x.lower() in by_name]
    mobs.append([m['Название'], int(m['Уровень'] or 1), m['Тип'], split(m['Добыча']) or ['трофей'], by_mob.get(m['Название'].lower(), []), ab, m['Архетип']])
artifacts = [[a['Название'], int(a['Уровень'] or 1), SLOTS.index(a['Тип']), POW.get(a['Сила'], 0.5)] for a in arts]

# all balance constants, evaluated in file order (later ones depend on earlier ones)
import math
def speed_from_safety(danger, battles_per_turn):  # game/balance/constants.py
    return -danger / ((battles_per_turn + danger) * (1 - battles_per_turn))
_env = {'speed_from_safety': speed_from_safety, 'math': math, 'int': int, 'float': float, 'round': round, 'min': min, 'max': max, 'sum': sum, 'abs': abs}
balance = {}
for b in J('balance.json'):
    try:
        val = eval(b['expr'], {'__builtins__': {}}, _env)
    except Exception:
        continue
    _env[b['name']] = val
    if isinstance(val, bool) or not isinstance(val, (int, float, tuple, list)):
        continue
    if isinstance(val, (tuple, list)):
        if all(isinstance(x, (int, float)) for x in val):
            val = [float(x) for x in val]
        elif all(isinstance(x, (tuple, list)) and all(isinstance(y, (int, float)) for y in x) for x in val):
            val = [[float(y) for y in x] for x in val]
        else:
            continue
    else:
        val = float(val)
    balance[b['name']] = val
bal = {b['name']: b['expr'] for b in J('balance.json')}
balance['HABITS_RIGHT_BORDERS'] = eval(bal['HABITS_RIGHT_BORDERS'])

# ---- companions ----
class TT_POLITIC:  # tt_logic/politic_power/constants.py
    MODIFIER_HERO_COMPANION = 1.5

comp_eff = {}
for x in J('enums/game.companions.abilities.effects.json')['ABILITIES']:
    eff = x['effect']['code'] if isinstance(x.get('effect'), dict) else str(x.get('effect'))
    m = re.match(r'(\w+)\((.*)\)$', eff)
    kind, args = (m.group(1), m.group(2)) if m else (eff, '')
    nums = [float(eval(re.sub(r'c\.(\w+)', lambda mm: repr(_env[mm.group(1)]), a), {'__builtins__': {}}, {'tt_politic_power_constants': TT_POLITIC}))
            for a in args.split(',') if a.strip()] if kind != 'ChangeHabits' else []
    if kind == 'ChangeHabits':
        src = re.search(r'COMPANION_([A-Z_]+)', args)
        nums = []; kind = 'ChangeHabits:' + ('HONOR' if 'HONOR' in args.split(',')[0] else 'PEACE') + ':' + (src.group(1) if src else '')
    if 'BattleAbility' in kind:
        kind = 'BattleAbility:' + {'BattleAbilityHit': 'HIT', 'BattleAbilityStrongHit': 'STRONG_HIT', 'BattleAbilityRunUpPush': 'RUN_UP_PUSH',
                                  'BattleAbilityFireball': 'FIREBALL', 'BattleAbilityPoisonCloud': 'POISON_CLOUD', 'BattleAbilityFreezing': 'FREEZING'}.get(kind, 'HIT')
    desc = x['description'] if isinstance(x['description'], str) else re.sub(r"[f']|%s.*|\{.*?\}", '', x['description']['code'])[:120]
    comp_eff[x['text']] = {'id': x['name'], 'kind': kind, 'args': nums, 'desc': desc}
# records built by helper functions (quest_money_reward(), huckster() in companions/abilities/effects.py) are not
# plain tuples and are missing from the extracted enum: rebuilt here with the same arguments
QMR = [0.5, 1.0, 2.0]  # QUEST_MONEY_REWARD_BORDERS
for name, text, desc, lft, rgt in [('CHARMING', 'очаровательный', 'очень симпатичен горожанам, герой получает крупный бонус к награде за задания', 1, 2),
                                   ('CUTE', 'милый', 'симпатичен горожанам, герой получает небольшой бонус к награде за задания', 0, 1),
                                   ('FRIGHTFUL', 'страшный', 'пугает горожан, герой получает меньшие награды за задания', 1, 0),
                                   ('TERRIBLE', 'мороз по коже', 'сильно пугает горожан, герой получает значительно меньшие награды за задание', 2, 1)]:
    sign = 1 if lft < rgt else -1
    comp_eff[text] = {'id': name, 'kind': 'QuestMoneyReward', 'args': [sign * QMR[lft], sign * QMR[rgt]], 'desc': desc}
_buy = abil['HUCKSTER']['params']['BUY_BONUS'][-1]  # heroes/abilities/nonbattle.py HUCKSTER
_sell5 = ((1 + _buy) * 1.5 - _env['INCOME_ARTIFACTS_FRACTION']) / _env['INCOME_LOOT_FRACTION'] - 1  # _sell_bonus(5), MAX_MONEY_ABILITIES_BONUS = 1.5
comp_eff['торгаш'] = {'id': 'HUCKSTER', 'kind': 'Huckster', 'args': [_buy / 2 / 5, _buy / 2, _sell5 / 2 / 5, _sell5 / 2],
                      'desc': 'помогает герою торговаться, увеличивая цены продажи и уменьшая цены покупки'}
RAR = ['обычный спутник', 'необычный спутник', 'редкий спутник', 'эпический спутник', 'легендарный спутник']
DED = ['нерешительный', 'смелый', 'храбрый', 'доблестный', 'героический']
companions = []
for c in C('companions.csv'):
    companions.append([c['Название'], RAR.index(c['Редкость']) if c['Редкость'] in RAR else 0, c['Тип'],
                       int(c['Здоровье'] or 300), [a for a in split(c['Способности']) if a in comp_eff],
                       DED.index(c['Самоотверженность']) if c['Самоотверженность'] in DED else 1])

# ---- cards ----
RARITY = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY']
cards = []
for c in J('enums/game.cards.types.json')['CARD']:
    # columns in this enum: name=title, value=availability, text=rarity, availability=effect
    rarity = c['text']['code'] if isinstance(c['text'], dict) else 'COMMON'
    eff = c['availability']['code'] if isinstance(c['availability'], dict) else ''
    m = re.match(r'effects\.(\w+)\((.*)\)$', eff)
    cards.append({'title': c['name'], 'rarity': RARITY.index(rarity) if rarity in RARITY else 0,
                  'premium': (c['value'] or {}).get('code') == 'FOR_PREMIUMS' if isinstance(c['value'], dict) else False,
                  'effect': m.group(1) if m else eff, 'args': m.group(2) if m else ''})

# ---- habits / races / archetypes ----
rel = J('enums/game.relations.json')
habits = {k: [[x['text'], x['col3']] for x in rel[k]] for k in ('HABIT_HONOR_INTERVAL', 'HABIT_PEACEFULNESS_INTERVAL')}
races = [[x['name'], x['text']] for x in rel['RACE']]
archetypes = [[x['name'], x['text'], x['description']] for x in rel['ARCHETYPE']]
qrel = J('enums/game.quests.relations.json')
quest_names = {x['name']: x['text'] for x in qrel['QUESTS']}
qmark = {x['type']: x['markers'] for x in J('questgen_quests.json') if isinstance(x.get('type'), str)}
quests = [[k, v, qmark.get(k.lower(), [])] for k, v in quest_names.items()]
donothing = [x['text'] for x in qrel['DONOTHING_TYPE']]

# ---- collection ----
coll = C('collection_items.csv')
collection = [[x['Книга'], x['Раздел'], x['Название']] for x in coll]


# ---- Amber Tails original content: bestiary and heroes (data/amber, replaces The Tale texts) ----
A = os.path.join(root, 'data', 'amber')
ARCH_ID = {x[1]: x[0] for x in archetypes}  # old archetype label -> id
amber_mobs = json.load(open(os.path.join(A, 'mobs.json'), encoding='utf-8'))
assert len(amber_mobs) == len(mobs), 'data/amber/mobs.json must keep one entry per monster, in the same order'
TYPE_LABEL = {'разумные двуногие': 'двуногие с мнением', 'животные': 'зверьё', 'чудовища': 'неучтённые твари', 'нежить': 'недоупокоенные',
              'хладнокровные гады': 'холоднокровки', 'демоны': 'подоблачные бесы', 'насекомые': 'членистые',
              'стихийные существа': 'погодные сущности', 'конструкты': 'самосборы', 'растения': 'дикорастущие'}  # mirrors api/_lib/setting.ts
for c in companions: c[2] = TYPE_LABEL.get(c[2], c[2])  # companions share the kinds of beings
mob_renames = {}
for m, a in zip(mobs, amber_mobs):
    mob_renames[m[0]] = a['name']
    m[0], m[2], m[3] = a['name'], TYPE_LABEL.get(m[2], m[2]), a['loot']
amber_heroes = json.load(open(os.path.join(A, 'heroes.json'), encoding='utf-8'))
races = [[r[0], amber_heroes['races'].get(r[0], r[1])] for r in races]
races += [[k, v] for k, v in amber_heroes['races'].items() if k not in {r[0] for r in races}]  # Amber Tails races
archetypes = [[x[0], *amber_heroes['archetypes'].get(x[0], x[1:])] for x in archetypes]
habits = amber_heroes['habits']
donothing = amber_heroes['donothing']
for m in mobs:  # archetype label shown in the bestiary
    aid = ARCH_ID.get(m[6]); m[6] = next((x[1] for x in archetypes if x[0] == aid), m[6])
# ---- Amber Tails original names and texts (data/amber/*.json, see scripts/amber_content.py) ----
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import amber_content
amber_ts = amber_content.apply(abil, mobs, artifacts, companions, comp_eff, cards, coll, SLOTS, RAR)
# Amber Tails' own cards go after The Tale ones, so saved card ids stay valid. gift = never drawn at random, only granted.
for c in json.load(open(os.path.join(root, 'data', 'amber', 'own_cards.json'), encoding='utf-8')):
    cards.append({'title': c['title'], 'rarity': c['rarity'], 'premium': c['premium'], 'effect': c['effect'], 'args': c['args'],
                  'flavor': c['text'], **({'gift': True} if c.get('gift') else {})})
collection = [[x['Книга'], x['Раздел'], x['Название']] for x in coll]

# ---- special effects of rare and epic artifacts (game/artifacts/effects.py) ----
# The Tale keeps per-artifact rare_effect / epic_effect in the database, not in the open repositories, so each artifact
# gets a fixed pair here: a rare effect and an epic one from pools that fit its slot (and physical/magical share).
RARE_POOLS = {0: ['PHYSICAL_DAMAGE', 'MAGICAL_DAMAGE', 'INITIATIVE'], 1: ['HEALTH', 'INITIATIVE', 'PHYSICAL_DAMAGE', 'MAGICAL_DAMAGE'],
              2: ['EXPERIENCE', 'CONCENTRATION', 'HEALTH'], 3: ['HEALTH', 'INITIATIVE', 'POWER'], 4: ['HEALTH', 'BAG', 'INITIATIVE'],
              5: ['PHYSICAL_DAMAGE', 'MAGICAL_DAMAGE', 'INITIATIVE'], 6: ['SPEED', 'POWER', 'BAG'], 7: ['HEALTH', 'BAG', 'SPEED'],
              8: ['SPEED', 'INITIATIVE'], 9: ['POWER', 'CONCENTRATION', 'EXPERIENCE'], 10: ['CONCENTRATION', 'EXPERIENCE', 'POWER']}
EPIC_POOLS = {0: ['GREAT_PHYSICAL_DAMAGE', 'GREAT_MAGICAL_DAMAGE', 'FLAME', 'ICE', 'POISON', 'VAMPIRE_STRIKE', 'CRITICAL_HIT', 'RECKLESSNESS'],
              1: ['ASTRAL_BARRIER', 'LAST_CHANCE', 'GREAT_INITIATIVE', 'REGENERATION', 'TERRIBLE_VIEW', 'GREAT_HEALTH'],
              2: ['GREAT_EXPERIENCE', 'CLOUDED_MIND', 'ESPRIT', 'PEACE_OF_MIND', 'TERRIBLE_VIEW', 'FORTITUDE'],
              3: ['GREAT_HEALTH', 'ASTRAL_BARRIER', 'UNBREAKABLE', 'GREAT_POWER', 'TERRIBLE_VIEW'],
              4: ['GREAT_HEALTH', 'REGENERATION', 'ASTRAL_BARRIER', 'UNBREAKABLE', 'REST_LENGTH', 'RESURRECT_LENGTH'],
              5: ['CRITICAL_HIT', 'GREAT_INITIATIVE', 'SPEEDUP', 'VAMPIRE_STRIKE', 'CHARM', 'RECKLESSNESS'],
              6: ['GREAT_SPEED', 'GREAT_POWER', 'TERRIBLE_VIEW', 'LUCK_OF_STRANGER', 'IDLE_LENGTH', 'GREAT_BAG'],
              7: ['GREAT_BAG', 'GREAT_HEALTH', 'REST_LENGTH', 'UNBREAKABLE', 'RESURRECT_LENGTH'],
              8: ['GREAT_SPEED', 'IDLE_LENGTH', 'REST_LENGTH', 'SPEEDUP'],
              9: ['CONVICTION', 'CHARM', 'LUCK_OF_HERO', 'LUCK_OF_STRANGER', 'SPECIAL_AURA', 'IDEOLOGICAL'],
              10: ['PEACE_OF_MIND', 'SPECIAL_AURA', 'FORTITUDE', 'IDEOLOGICAL', 'LAST_CHANCE', 'ESPRIT', 'GREAT_EXPERIENCE']}
art_effects = json.load(open(os.path.join(root, 'data', 'amber', 'artifact_effects.json'), encoding='utf-8'))
for k, v in art_effects.items():
    v['text'] = re.sub(r'\{ability:(\w+)\}', lambda mm: abil[mm.group(1)]['name'], v['text'])
for i, a in enumerate(artifacts):
    slot, phys = a[2], a[3]
    rare = RARE_POOLS[slot]
    if 'PHYSICAL_DAMAGE' in rare and 'MAGICAL_DAMAGE' in rare:  # damage effect follows the artifact's power type
        rare = [x for x in rare if x != ('MAGICAL_DAMAGE' if phys >= 0.5 else 'PHYSICAL_DAMAGE')]
    epic = EPIC_POOLS[slot]
    if 'GREAT_PHYSICAL_DAMAGE' in epic:
        epic = [x for x in epic if x != ('GREAT_MAGICAL_DAMAGE' if phys >= 0.5 else 'GREAT_PHYSICAL_DAMAGE')]
    a.extend([rare[(i * 7 + slot) % len(rare)], epic[(i * 5 + slot * 3) % len(epic)]])
    for e in a[4:]: assert e in art_effects, e

def ts(name, val, typ=''): return f'export const {name}{typ} = {json.dumps(val, ensure_ascii=False)};\n'
out = ("// AUTO-GENERATED by scripts/build_tale_data.py from data/the-tale — do not edit by hand.\n"
       "// Source: The Tale (https://github.com/the-tale), BSD-3-Clause, Copyright (c) 2012 Yaletski Aliaksei. See NOTICE.md.\n"
       "/* eslint-disable */\n"
       "export interface AbilityDef { name: string; type: string; active: boolean; avail: string; priority: number[]; maxLevel: number; desc: string; params: Record<string, any> }\n"
       "export interface CardDef { title: string; rarity: number; premium: boolean; effect: string; args: string; flavor?: string; gift?: boolean }\n"
       "export interface CompAbilityDef { id: string; kind: string; args: number[]; desc: string }\n"
       + ts('SLOTS', SLOTS, ': string[]')
       + ts('ABILITIES', abil, ': Record<string, AbilityDef>')
       + "// [name, minLevel, type, loot[], artifactIdx[], abilityIds[], archetype]\n"
       + ts('MOB_RENAMES', mob_renames, ': Record<string, string>')
       + ts('MOBS', mobs, ': [string, number, string, string[], number[], string[], string][]')
       + "// [name, minLevel, slot, physicalShare, rareEffect, epicEffect]\n"
       + ts('ARTIFACTS', artifacts, ': [string, number, number, number, string, string][]')
       + "export interface ArtifactEffectDef { name: string; text: string; ability?: string }\n"
       + ts('ARTIFACT_EFFECTS', art_effects, ': Record<string, ArtifactEffectDef>')
       + "// [name, rarity 0..4, type, maxHealth, abilities[], dedication 0..4]\n"
       + ts('COMPANIONS', companions, ': [string, number, string, number, string[], number][]')
       + ts('COMPANION_ABILITIES', comp_eff, ': Record<string, CompAbilityDef>')
       + ts('COMPANION_RARITY', RAR, ': string[]') + ts('COMPANION_DEDICATION', DED, ': string[]')
       + ts('CARDS', cards, ': CardDef[]')
       + ts('HABITS', habits, ': Record<string, [string, string][]>')
       + ts('RACES', races, ': [string, string][]') + ts('ARCHETYPES', archetypes, ': [string, string, string][]')
       + "// [id, title, markers]\n" + ts('QUEST_TYPES', quests, ': [string, string, string[]][]')
       + ts('DONOTHING', donothing, ': string[]')
       + "// [book, section, title]; texts in public/lore/collection.json\n" + ts('COLLECTION', collection, ': [string, string, string][]')
       + ts('BALANCE', balance, ': Record<string, any>') + amber_ts)
open(os.path.join(root, 'api', '_lib', 'tale.ts'), 'w', encoding='utf-8').write(out)

pub = os.path.join(root, 'public', 'lore')
json.dump([{'name': x['Название'], 'type': x['Книга'], 'section': x['Раздел'], 'text': x['Текст'].strip(), 'author': '', 'url': ''} for x in coll],
          open(os.path.join(pub, 'collection.json'), 'w', encoding='utf-8'), ensure_ascii=False)
json.dump([{'name': v['name'], 'type': {'BATTLE': 'боевая', 'NONBATTLE': 'мирная', 'COMPANION': 'для спутника'}.get(v['type'], v['type']),
            'level': '', 'availability': {'FOR_MONSTERS': 'только монстры', 'FOR_PLAYERS': 'только герои', 'FOR_ALL': 'все'}.get(v['avail'], v['avail']),
            'active': 'активная' if v['active'] else 'пассивная', 'text': v['desc'], 'author': '', 'url': ''} for v in abil.values()],
          open(os.path.join(pub, 'abilities.json'), 'w', encoding='utf-8'), ensure_ascii=False)
json.dump([{'name': c['title'], 'type': ['обычная', 'необычная', 'редкая', 'эпическая', 'легендарная'][c['rarity']], 'level': '', 'text': c.get('flavor', ''), 'author': '', 'url': ''} for c in cards],
          open(os.path.join(pub, 'cards.json'), 'w', encoding='utf-8'), ensure_ascii=False)
json.dump([{'name': m[0], 'level': str(m[1]), 'type': m[2], 'archetype': m[6], 'loot': ', '.join(m[3]), 'text': a['text'], 'author': '', 'url': ''}
           for m, a in zip(mobs, amber_mobs)], open(os.path.join(pub, 'mobs.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print(len(abil), 'abilities', len(mobs), 'mobs', len(artifacts), 'arts', len(companions), 'companions', len(comp_eff), 'comp abilities',
      len(cards), 'cards', len(collection), 'collection', len(quests), 'quests')
print(sum(1 for m in mobs if len(m[5]) > 1), 'mobs with abilities')
