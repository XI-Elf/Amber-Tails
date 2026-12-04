"""Landscape of Amber Tails: the Amber Ledge, a land that ends at a cliff over the open sky.

Replaces the map part of api/_lib/world_data.ts (terrain, rivers, city names and positions, roads, region labels)
and keeps balance constants and economic tables.

Cities v2: the old 16 cities (frozen in data/amber/cities_v1.json, with their Masters) are merged into one city
per region (see MERGE). Each city is home to several peoples that get along (shares in `races`, see RACE_RELATIONS);
its Masters come from the merged cities and follow that mix. OLD_PLACE_TO_NEW / OLD_PERSON_TO_NEW let the server
move saved heroes and the shared world row to the new ids (api/_lib/world.ts upgradeWorld, engine.ts migrate).

The map is a grid of pointy-top hexes in "odd-r" offset coordinates: odd rows are shifted half a cell right.
The canvas is bigger than the known Ledge: the cells around it are terra incognita that heroes open up
over time (see api/_lib/world.ts, exploration). Their terrain is generated here too, so it is fixed and fair.

Usage: python3 -I scripts/generate_landscape.py   (no dependencies, deterministic)
"""
import heapq, json, math, os, random, re

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(root, 'api', '_lib', 'world_data.ts')
src = open(OUT, encoding='utf-8').read()
def const(name):
    m = re.search(r'^export const %s[^=]*= (.*);$' % name, src, re.M)
    return m.group(1)
V1 = json.load(open(os.path.join(root, 'data', 'amber', 'cities_v1.json'), encoding='utf-8'))
OLD_PLACES, OLD_PERSONS, OLD_LEGACY = V1['places'], V1['persons'], V1['legacy']
BALANCE_SRC, ECONOMIC_SRC = const('WORLD_BALANCE'), const('ECONOMIC')

# the known Ledge is DW x DH design cells; the canvas adds OX columns west, OY rows north and more to the east/south
DW, DH = 40, 30
OX, OY = 8, 6           # OY must be even: the odd-r row parity of the Ledge stays the same
W, H = DW + OX + 8, DH + OY + 6
rnd = random.Random(20261130)

# ---------- hex helpers (odd-r offset <-> axial) ----------
def to_axial(x, y): return x - (y - (y & 1)) // 2, y
def from_axial(q, r): return q + (r - (r & 1)) // 2, r
def hex_dist(a, b):
    (q1, r1), (q2, r2) = to_axial(*a), to_axial(*b)
    return (abs(q1 - q2) + abs(q1 + r1 - q2 - r2) + abs(r1 - r2)) // 2
# direction letters for road paths: r = east, l = west, e = north-east, q = north-west, c = south-east, z = south-west
DIRS = {'r': (1, 0), 'l': (-1, 0), 'e': (1, -1), 'q': (0, -1), 'c': (0, 1), 'z': (-1, 1)}
def step(x, y, ch):
    q, r = to_axial(x, y)
    dq, dr = DIRS[ch]
    return from_axial(q + dq, r + dr)
def neighbors(x, y):
    for ch in DIRS:
        nx, ny = step(x, y, ch)
        if 0 <= nx < W and 0 <= ny < H: yield nx, ny, ch
def hex_line(a, b):
    """cells on a straight hex line from a to b (cube lerp + round)"""
    (q1, r1), (q2, r2) = to_axial(*a), to_axial(*b)
    n = max(1, hex_dist(a, b))
    out = []
    for i in range(n + 1):
        t = i / n
        q, r = q1 + (q2 - q1) * t + 1e-6, r1 + (r2 - r1) * t + 1e-6
        s = -q - r
        rq, rr, rs = round(q), round(r), round(s)
        dq, dr, ds = abs(rq - q), abs(rr - r), abs(rs - s)
        if dq > dr and dq > ds: rq = -rr - rs
        elif dr > ds: rr = -rq - rs
        c = from_axial(rq, rr)
        if not out or out[-1] != c: out.append(c)
    return out

# value noise, so borders are ragged and not circles
GRID = {}
def lattice(ix, iy, octave):
    k = (ix, iy, octave)
    if k not in GRID: GRID[k] = rnd.random()
    return GRID[k]
def noise(x, y, scale=4.0, octave=0):
    fx, fy = x / scale, y / scale
    ix, iy = math.floor(fx), math.floor(fy)
    tx, ty = fx - ix, fy - iy
    sx, sy = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
    a, b = lattice(ix, iy, octave), lattice(ix + 1, iy, octave)
    c, d = lattice(ix, iy + 1, octave), lattice(ix + 1, iy + 1, octave)
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy
def blob(x, y, cx, cy, r, rough=0.35, octave=1):
    """< 1 inside a ragged blob"""
    return math.hypot(x - cx, y - cy) / r + (noise(x, y, 3.0, octave) - 0.5) * rough * 2

# the cliff: land to the west of it, open sky to the east
def edge(y):
    return 30.5 + 1.6 * math.sin(y * 0.55 + 0.8) + 1.1 * math.sin(y * 1.7) + (noise(0, y, 2.5, 7) - 0.5) * 2.2

# ---------- terrain types (base, wild land; cities turn it into fields, suburbs etc. at run time) ----------
TERRAINS = ['SKY', 'STORM', 'FLOATING_ROCK', 'CLIFF', 'MOUNTAINS', 'HILLS', 'PUMICE', 'HEATH',
            'FOREST', 'DARK_FOREST', 'SWAMP', 'MIST', 'RIVER', 'FALLS', 'LAKE', 'WRECKS']
TI = {t: i for i, t in enumerate(TERRAINS)}

ISLANDS = [  # floating rocks: x, y, radius (design coordinates of the Ledge)
    (35, 11, 1.9), (37, 22, 1.6), (34, 4, 1.0), (36, 16, 0.9), (33, 27, 1.0), (37, 7, 0.8), (35, 25, 0.7), (33, 21, 0.7), (34, 15, 0.6),
    # beyond the known sky
    (42.5, 3, 1.7), (44, 13, 2.2), (42, 26, 1.5), (45.5, 31, 1.3), (41, -3, 1.2), (38, 33, 1.0),
]
LAKES = [  # name, x, y, radius
    ('Омут Сплетен', 4.6, 15.6, 1.25), ('Бурое Око', 10.6, 23.6, 1.5), ('Кисельное озеро', 25.2, 27.2, 1.35),
    ('Стылое озеро', 18, -3.5, 1.6),
]

def design(x, y):
    """canvas cell -> design coordinates (hex centre, odd rows shifted)"""
    return x - OX + 0.5 * (y & 1), y - OY

def ledge_cell(x, y):
    """terrain of the old Ledge (design coordinates inside 0..DW, 0..DH)"""
    e = edge(y)
    if x > e:
        t = 'SKY'
        if x >= 39 - (noise(x, y, 3, 2) > 0.6) or blob(x, y, 39.5, 17, 2.6, 0.5, 3) < 1: t = 'STORM'
        return t
    if x > e - 1: return 'CLIFF'
    t = 'HEATH'
    if blob(x, y, 9, 12, 10.5, 0.4, 5) < 1 or blob(x, y, 15, 17, 4.5, 0.4, 5) < 1: t = 'FOREST'
    if blob(x, y, 7, 10, 6.0, 0.45, 6) < 1 or blob(x, y, 3, 17, 3.0, 0.4, 6) < 1: t = 'DARK_FOREST'
    if blob(x, y, 26, 21, 3.2, 0.4, 8) < 1: t = 'HILLS'
    if blob(x, y, 27, 10, 4.6, 0.45, 9) < 1: t = 'PUMICE'
    if blob(x, y, 9, 25, 6.0, 0.4, 10) < 1 or blob(x, y, 16, 27, 3.2, 0.4, 10) < 1: t = 'SWAMP'
    if blob(x, y, 23, 25, 3.6, 0.45, 11) < 1: t = 'MIST'
    ridge = abs(y - (2.2 + 1.6 * math.sin(x * 0.45))) + (noise(x, y, 2.5, 12) - 0.5) * 3
    if 10 <= x <= 29 + (noise(x, y, 3, 13) > 0.5):
        if ridge < 1.8: t = 'MOUNTAINS'
        elif ridge < 3.4 and t not in ('PUMICE',): t = 'HILLS'
    return t

def outer_cell(x, y):
    """terra incognita around the Ledge: north peaks, western thorn hills, southern ship graveyard, eastern sky"""
    e = edge(y)
    if x > e:
        return 'STORM' if x >= 46.5 - (noise(x, y, 3, 22) > 0.55) * 1.5 else 'SKY'
    if x > e - 1: return 'CLIFF'
    n1, n2 = noise(x, y, 4.5, 20), noise(x, y, 3.5, 21)
    if y < 0:  # Ледяные Зубцы
        if n1 > 0.45 or y < -4: return 'MOUNTAINS'
        return 'HILLS' if n2 > 0.35 else 'HEATH'
    if y >= DH:  # Кладбище Кораблей and Солёные Топи
        if blob(x, y, 19, 33.5, 5.5, 0.5, 23) < 1: return 'WRECKS'
        if n1 > 0.58: return 'SWAMP'
        return 'MIST' if n2 > 0.72 else 'HEATH'
    # x < 0: Шиповые Холмы
    if n1 > 0.62: return 'DARK_FOREST'
    if n1 > 0.42: return 'FOREST'
    return 'HILLS' if n2 > 0.55 else 'HEATH'

terrain = [['HEATH'] * W for _ in range(H)]
for y in range(H):
    for x in range(W):
        dx, dy = design(x, y)
        inside = 0 <= dx < DW and 0 <= dy < DH
        t = ledge_cell(dx, dy) if inside else outer_cell(dx, dy)
        if t in ('SKY', 'STORM') and any(blob(dx, dy, ix, iy, r, 0.3, 4) < 1 for ix, iy, r in ISLANDS): t = 'FLOATING_ROCK'
        if t not in ('SKY', 'STORM', 'FLOATING_ROCK', 'CLIFF'):
            if any(blob(dx, dy, lx, ly, r, 0.25, 24) < 1 for _, lx, ly, r in LAKES): t = 'LAKE'
        terrain[y][x] = t

# ---------- cities: same ids, races and sizes as before; new names and places ----------
# id: name, genitive, prepositional, x, y (design coordinates of the Ledge)
NEW = {
    0: ('Дымная Верфь', 'Дымной Верфи', 'Дымной Верфи', 28, 13),
    1: ('Висячий Причал', 'Висячего Причала', 'Висячем Причале', 35, 11),
    2: ('Смолокурня', 'Смолокурни', 'Смолокурне', 13, 15),
    3: ('Громовая Кузня', 'Громовой Кузни', 'Громовой Кузне', 22, 5),
    4: ('Тенистая Сень', 'Тенистой Сени', 'Тенистой Сени', 6, 9),
    5: ('Канатный Брод', 'Канатного Брода', 'Канатном Броде', 21, 16),
    6: ('Флюгерня', 'Флюгерни', 'Флюгерне', 25, 21),
    7: ('Пемзовая Шахта', 'Пемзовой Шахты', 'Пемзовой Шахте', 27, 8),
    8: ('Мшистый Омут', 'Мшистого Омута', 'Мшистом Омуте', 3, 18),
    9: ('Ржавое Гнездо', 'Ржавого Гнезда', 'Ржавом Гнезде', 7, 25),
    10: ('Клыкастый Утёс', 'Клыкастого Утёса', 'Клыкастом Утёсе', 29, 25),
    11: ('Буревой Насест', 'Буревого Насеста', 'Буревом Насесте', 37, 22),
    12: ('Утильный Торжок', 'Утильного Торжка', 'Утильном Торжке', 15, 26),
    13: ('Светлячья Поляна', 'Светлячьей Поляны', 'Светлячьей Поляне', 12, 4),
    14: ('Туманная Канцелярия', 'Туманной Канцелярии', 'Туманной Канцелярии', 22, 24),
    15: ('Последняя Капля', 'Последней Капли', 'Последней Капле', 28, 18),
}
DESC = {
    0: 'Столица Уступа и главная верфь. Корабли здесь не строят, а выращивают из китового хряща, жести и долгов. Дым считается гражданской добродетелью.',
    1: 'Летучий город на скале, привязанной к небу честным словом. Квартплата зависит от высоты и ветра.',
    2: 'Лесной городок, где гонят смолу для корабельных пузырей. Деревья подают на смолокуров жалобы, и их иногда рассматривают.',
    3: 'Дварфы куют громовые котлы для кораблей и продают грозы оптом. Мелкие молнии отпускаются только по рецепту.',
    4: 'Эльфы живут под кронами, которые сами решают, когда наступает ночь. Часы здесь считаются невежливыми.',
    5: 'Брод через Медвянку по канатам, натянутым над водой. Пошлину берут и за переход, и за раздумья перед ним.',
    6: 'Город флюгеров-предсказателей. Флюгера спорят друг с другом о ветре, а горожане делают ставки.',
    7: 'Здесь добывают летучую пемзу. Шахта уходит вверх, и самые опытные горняки работают ногами к небу.',
    8: 'Эльфийская деревня у омута, в котором отражается не то, что над ним, а то, что о нём думают.',
    9: 'Гоблинская деревня на сваях из обломков упавших кораблей. Всё здесь кому-то принадлежало раньше.',
    10: 'Пиратская стоянка на уступе Срыва. Официально это Почётное общество вольных воздухоплавателей.',
    11: 'Орочий насест в грозовой стене. Сюда свозят добычу, громоотводы и ветеранов с привычкой искрить.',
    12: 'Рынок утиля, где продают живые запчасти: моторы, которые мурлычут, и котлы, которые кусаются.',
    13: 'Поляна, где светлячков пасут как скот и доят по ночам на фонарное масло.',
    14: 'Застава, где туман оформляют по всем правилам. Без справки о существовании через неё не пройти.',
    15: 'Деревня у края водопада, который падает в Пучину и никогда не долетает до дна.',
}
def cell(dx, dy): return dx + OX, dy + OY
old_places = []  # the 16 cities of v1 at their landscape positions (terrain below is fixed by them)
for old in OLD_PLACES:
    name, gen, prep, x, y = NEW[old['id']]
    cx, cy = cell(x, y)
    old_places.append({'id': old['id'], 'name': name, 'forms': [name, gen, prep], 'x': cx, 'y': cy,
                       'race': old['race'], 'size': old['size'], 'persons': old['persons']})

# ---------- cities v2: one city per region, several peoples in each ----------
# Relations of peoples, symmetric: 1 friends, 0 neutral, -1 don't get along. A city only mixes peoples with >= 0.
RACE_IDS = ['HUMAN', 'ELF', 'ORC', 'GOBLIN', 'DWARF', 'HALFLING']  # человек, эльф, орк, гоблин, гном, полурослик
REL = {
    ('ELF', 'ORC'): -1, ('ELF', 'GOBLIN'): -1, ('DWARF', 'GOBLIN'): -1,
    ('ORC', 'GOBLIN'): 1, ('DWARF', 'ORC'): 1,
    ('HUMAN', 'ELF'): 1, ('HUMAN', 'DWARF'): 1,
    ('HALFLING', 'HUMAN'): 1, ('HALFLING', 'DWARF'): 1,
}  # other pairs are neutral
def rel(a, b):
    if a == b: return 1
    return REL.get((a, b), REL.get((b, a), 0))
RACE_RELATIONS = {a: {b: rel(a, b) for b in RACE_IDS if b != a} for a in RACE_IDS}

# kept v1 city -> (merged v1 cities, new size, peoples, description)
MERGE = [
    (0, [7, 15], 6, {'HUMAN': .45, 'DWARF': .25, 'HALFLING': .15, 'ORC': .15},
     'Столица Уступа и главная верфь Пемзовых Пустошей. Корабли здесь не строят, а выращивают из китового хряща, жести и долгов. '
     'Люди ведут бумаги, гномы держат пемзовую шахту, орки чинят громовые котлы, а полурослики кормят всех и записывают, кто сколько должен. '
     'Дым считается гражданской добродетелью, а водопад бывшей Последней Капли — городским фонтаном.'),
    (1, [], 5, {'HUMAN': .40, 'ELF': .30, 'HALFLING': .20, 'DWARF': .10},
     'Летучий город над Небесной Пучиной, привязанный к небу честным словом. Квартплата зависит от высоты и ветра. '
     'Эльфы живут на верхних ярусах, люди посередине, полурослики держат трактиры у причалов, а гномы следят, чтобы скала не передумала лететь.'),
    (2, [4, 8], 5, {'ELF': .45, 'HUMAN': .30, 'HALFLING': .15, 'DWARF': .10},
     'Город Смоляной Чащи: смолокурни, кроны, которые сами решают, когда ночь, и омут, в котором отражается то, что о нём думают. '
     'Эльфы и люди гонят смолу для корабельных пузырей, полурослики растят огороды на опушках, гномы ставят котлы, а деревья подают на всех жалобы, и их иногда рассматривают.'),
    (3, [13], 5, {'DWARF': .55, 'ORC': .20, 'HUMAN': .15, 'HALFLING': .10},
     'Кузня под Хребтом Старого Грома. Гномы куют громовые котлы и продают грозы оптом, орки испытывают котлы на себе, '
     'полурослики варят кузнецам обед. Мелкие молнии отпускаются только по рецепту, а светлячков с бывшей Поляны доят на фонарное масло.'),
    (5, [], 4, {'HUMAN': .45, 'HALFLING': .25, 'GOBLIN': .15, 'ORC': .15},
     'Брод через Медвянку по канатам посреди Верескового Простора. Пошлину берут и за переход, и за раздумья перед ним. '
     'Здесь встречаются все обозы, поэтому в городе живут все, кто на обозах зарабатывает: люди и полурослики держат постоялые дворы, гоблины и орки — всё остальное.'),
    (9, [12], 4, {'GOBLIN': .45, 'ORC': .30, 'HUMAN': .15, 'HALFLING': .10},
     'Город на сваях из упавших кораблей посреди Ржавых Трясин, с рынком живых запчастей: моторы мурлычут, котлы кусаются. '
     'Гоблины торгуют, орки примеряют, люди и полурослики приезжают за дешёвым и уезжают без кошелька.'),
    (11, [10], 4, {'ORC': .45, 'GOBLIN': .30, 'HUMAN': .25},
     'Пиратский насест в Грозовом Вале, куда перебралось Почётное общество вольных воздухоплавателей с Клыкастого Утёса. '
     'Орки ходят в рейды, гоблины делят добычу, люди ведут бухгалтерию благотворительности.'),
    (14, [6], 3, {'HUMAN': .50, 'ELF': .25, 'HALFLING': .15, 'DWARF': .10},
     'Застава Молочного Дола, где туман оформляют по всем правилам, а флюгера с бывшей Флюгерни спорят о ветре и подают апелляции. '
     'Без справки о существовании через неё не пройти. Люди и эльфы пишут справки, полурослики их подшивают, гномы хранят архив в камне.'),
]
for _, _, _, mix, _ in MERGE:
    assert abs(sum(mix.values()) - 1) < 1e-9 and all(r in RACE_IDS for r in mix), mix
    for a in mix:
        for b in mix: assert rel(a, b) >= 0, (a, b)
MASTER_RACES = {'HUMAN', 'ELF', 'ORC', 'GOBLIN', 'DWARF', 'HALFLING'}
NAME_SOURCE = {'HALFLING': 'HUMAN'}  # halfling Masters are taken from the human ones (same names)
PLACE_MAX_PERSONS = json.loads(BALANCE_SRC)['PLACE_MAX_PERSONS']

old_to_new = [0] * len(OLD_PLACES)
for nid, (keep, merged, *_ ) in enumerate(MERGE):
    for o in [keep, *merged]: old_to_new[o] = nid
assert sorted(set(old_to_new)) == list(range(len(MERGE)))
by_old = {p['id']: p for p in old_places}
used, persons, person_to_new, places = set(), [], [-1] * len(OLD_PERSONS), []
for nid, (keep, merged, size, mix, desc) in enumerate(MERGE):
    k = by_old[keep]
    n = PLACE_MAX_PERSONS[size]
    master_mix = {r: v for r, v in mix.items() if r in MASTER_RACES}
    tot = sum(master_mix.values())
    want = {r: v / tot * n for r, v in master_mix.items()}
    cnt = {r: int(v) for r, v in want.items()}
    for r in sorted(want, key=lambda r: -(want[r] - cnt[r]))[: n - sum(cnt.values())]: cnt[r] += 1
    home = [i for o in [keep, *merged] for i in by_old[o]['persons']]
    chosen, race_of = [], {}
    for r in sorted(cnt, key=lambda r: -master_mix[r]):
        src_r = NAME_SOURCE.get(r, r)
        local = [i for i in home if i not in used and OLD_PERSONS[i]['race'] == src_r]
        far = sorted((hex_dist((k['x'], k['y']), (by_old[OLD_PERSONS[i]['place']]['x'], by_old[OLD_PERSONS[i]['place']]['y'])), i)
                     for i in range(len(OLD_PERSONS)) if i not in used and i not in home and OLD_PERSONS[i]['race'] == src_r)
        for i in (local + [i for _, i in far])[: cnt[r]]: used.add(i); chosen.append(i); race_of[i] = r
    for i in home:  # not enough Masters of some people: fill up with the city's own
        if len(chosen) >= n: break
        if i not in used: used.add(i); chosen.append(i)
    ids = []
    for i in chosen:
        q = dict(OLD_PERSONS[i]); q['id'] = len(persons); q['place'] = nid; q['race'] = race_of.get(i, q['race'])
        person_to_new[i] = q['id']; persons.append(q); ids.append(q['id'])
    race = max(mix, key=lambda r: mix[r])
    places.append({'id': nid, 'name': k['name'], 'forms': k['forms'], 'x': k['x'], 'y': k['y'], 'race': race,
                   'races': {r: round(v, 4) for r, v in sorted(mix.items(), key=lambda kv: -kv[1])},
                   'size': size, 'persons': ids, 'desc': desc})
# every old name (v0 names and removed v1 cities) -> new id
legacy = {name: old_to_new[oid] for name, oid in OLD_LEGACY.items()}
for o in old_places:
    if o['name'] not in {p['name'] for p in places}: legacy[o['name']] = old_to_new[o['id']]
city_at = {(p['x'], p['y']): p['id'] for p in places}

# ---------- rivers: chains of neighbouring hexes from the source to a lake, a swamp or the Great Drop ----------
RIVERS = [  # name, waypoints (design), what it ends in
    ('Медвянка', [(17, 4), (17, 8), (19, 11), (21, 16), (24, 17), (27, 18), (28, 18), (33, 18)]),
    ('Ржавица', [(11, 3), (10, 8), (10, 13), (9, 18), (10, 22), (10.6, 23.6)]),
    ('Шептун', [(8, 12), (6, 14), (4.6, 15.6)]),
    ('Простушка', [(19, 19), (21, 22), (23.5, 25.5), (25.2, 27.2)]),
]
rivers = []
for name, pts in RIVERS:
    pts = [cell(round(x - 0.5 * ((round(y) + OY) & 1)), round(y)) for x, y in pts]
    cells = []
    for a, b in zip(pts, pts[1:]):
        for c in hex_line(a, b):
            if not cells or cells[-1] != c: cells.append(c)
    out = []
    for x, y in cells:
        t = terrain[y][x]
        if t in ('SKY', 'STORM', 'FLOATING_ROCK'): break
        out.append([x, y])
        if t == 'LAKE': break
        if t == 'CLIFF': terrain[y][x] = 'FALLS'; break
        terrain[y][x] = 'RIVER'
    rivers.append({'name': name, 'cells': out})

for p in old_places:  # a city stands on solid ground: no city in open sky, lake or storm (v1 cells kept: terrain stays the same)
    t = terrain[p['y']][p['x']]
    assert t not in ('SKY', 'STORM', 'LAKE'), (p['name'], t)
    if t in ('RIVER', 'FALLS', 'CLIFF') and p['id'] not in (5, 15): terrain[p['y']][p['x']] = 'HEATH'

# the cliff must be an unbroken line: edge(y) picks one hex per row, and where it jumps between rows a land hex
# touches the open sky diagonally (e.g. a heath hex next to a cliff that sticks out into the sky). Every land hex
# that touches the sky becomes the cliff (cities, rivers and the falls stay), and a cliff hex that no longer
# touches land falls back to the sky.
AIR = ('SKY', 'STORM', 'FLOATING_ROCK')
def inner_neighbors(x, y): return [(nx, ny) for nx, ny, _ in neighbors(x, y)]
to_cliff = [(x, y) for y in range(H) for x in range(W)
            if terrain[y][x] not in AIR + ('CLIFF', 'LAKE', 'RIVER', 'FALLS') and (x, y) not in city_at and any(terrain[ny][nx] in AIR for nx, ny in inner_neighbors(x, y))]
for x, y in to_cliff: terrain[y][x] = 'CLIFF'
for y in range(H):
    for x in range(W):
        if terrain[y][x] == 'CLIFF' and all(terrain[ny][nx] in AIR + ('CLIFF',) for nx, ny in inner_neighbors(x, y)):
            dx, dy = design(x, y)
            terrain[y][x] = 'FLOATING_ROCK' if any(blob(dx, dy, ix, iy, r, 0.3, 4) < 1 for ix, iy, r in ISLANDS) else 'SKY'

# the known world at the start: the old Ledge
KNOWN = [OX, OY, OX + DW, OY + DH]
def known(x, y): return KNOWN[0] <= x < KNOWN[2] and KNOWN[1] <= y < KNOWN[3]

# ---------- roads and air lanes (the server re-plans them the same way, see buildRoad in world.ts) ----------
COST = {'SKY': 3, 'STORM': 25, 'FLOATING_ROCK': 2, 'CLIFF': 5, 'MOUNTAINS': 7, 'HILLS': 2, 'PUMICE': 1.5, 'HEATH': 1,
        'FOREST': 1.6, 'DARK_FOREST': 2.6, 'SWAMP': 2.6, 'MIST': 1.6, 'RIVER': 4, 'FALLS': 12, 'LAKE': 30, 'WRECKS': 2.2}
def path(a, b):
    sx, sy, gx, gy = a['x'], a['y'], b['x'], b['y']
    best = {(sx, sy): 0}; prev = {}; q = [(0, sx, sy)]
    while q:
        d, x, y = heapq.heappop(q)
        if (x, y) == (gx, gy): break
        if d > best[(x, y)]: continue
        for nx, ny, ch in neighbors(x, y):
            if not known(nx, ny): continue
            if (nx, ny) in city_at and (nx, ny) != (gx, gy): continue
            nd = d + COST[terrain[ny][nx]]
            if nd < best.get((nx, ny), 1e9):
                best[(nx, ny)] = nd; prev[(nx, ny)] = (x, y, ch); heapq.heappush(q, (nd, nx, ny))
    s, cur = '', (gx, gy)
    while cur != (sx, sy):
        px, py, ch = prev[cur]; s = ch + s; cur = (px, py)
    return s
pairs = sorted((hex_dist((a['x'], a['y']), (b['x'], b['y'])), a['id'], b['id']) for a in places for b in places if a['id'] < b['id'])
parent = list(range(len(places)))
def find(i):
    while parent[i] != i: i = parent[i]
    return i
edges = set()
for d, a, b in pairs:
    if find(a) != find(b): parent[find(a)] = find(b); edges.add((a, b))
for p in places:
    near = sorted((hex_dist((p['x'], p['y']), (o['x'], o['y'])), o['id']) for o in places if o['id'] != p['id'])[:2]
    for d, o in near:
        if d < 9: edges.add(tuple(sorted((p['id'], o))))
roads = []
for a, b in sorted(edges):
    pa = path(places[a], places[b])
    roads.append({'id': len(roads), 'a': a, 'b': b, 'path': pa, 'length': len(pa)})

# ---------- region labels ----------
# name, x, y (label centre, design cells of the Ledge), kind, angle, description. Labels outside the known
# Ledge show up when heroes open the cell under them.
REGIONS = [
    ('Небесная Пучина', 35.4, 14.3, 'sky', 0, 'Бездонное небо за Срывом. Упавшее туда считается списанным, кроме долгов: долги возвращаются сами.'),
    ('Грозовой Вал', 38.9, 16.5, 'storm', 90, 'Вечная стена туч. Капитаны прячут в ней добычу, а гроза ведёт учёт и берёт десятину.'),
    ('Великий Срыв', 32.4, 5.5, 'cliff', 80, 'Отвесная кромка земли. Под ней только облака, на уступах гнездятся причалы, а таблички «Осторожно, край» давно украдены.'),
    ('Хребет Старого Грома', 19.5, 1.4, 'mountains', 0, 'Северные пики, где выращивают грозы. Старый Гром, говорят, до сих пор числится в них на полставки.'),
    ('Пемзовые Пустоши', 26.5, 11.3, 'pumice', 0, 'Камни здесь легче воздуха, если их правильно обидеть. Из них делают летучие кили.'),
    ('Смоляная Чаща', 8.5, 13.5, 'forest', 0, 'Тёмный лес смоляных великанов. Тропы переставляются за ночь, а деревья держат профсоюз.'),
    ('Ржавые Трясины', 8.6, 28.3, 'swamp', 0, 'Бурая вода с запахом железа. Тут лежат обломки упавших кораблей, и некоторые ещё дышат.'),
    ('Молочный Дол', 21.5, 27.9, 'mist', 0, 'Низина, где туман стоит по пояс и требует, чтобы к нему обращались на «вы».'),
    ('река Медвянка', 24.4, 15.6, 'river', 18, 'Сладковатая река от гор к Срыву. В Пучину она падает бесконечно и, кажется, получает от этого удовольствие.'),
    ('Ржавица', 11.4, 19.5, 'river', 80, 'Река из-под Хребта, рыжая от старых котлов. Течёт медленно, потому что всё время что-то несёт.'),
    ('Шептун', 7.2, 15.3, 'river', -40, 'Ручей, который пересказывает всё, что слышал выше по течению. Привирает.'),
    ('Простушка', 21.6, 21.6, 'river', 55, 'Мелкая речка без особых претензий. Единственная на Уступе, которой нечего скрывать.'),
    ('Омут Сплетен', 4.6, 14.2, 'lake', 0, 'В нём отражается не то, что над ним, а то, что о нём думают. Купаться не советуют: узнаешь лишнее.'),
    ('Бурое Око', 10.6, 22.0, 'lake', 0, 'Озеро посреди трясин. Смотрит на небо так пристально, что облака стараются обходить его стороной.'),
    ('Кисельное озеро', 26.2, 29.1, 'lake', 0, 'Густое и сладкое, с берегами, которые лучше не трогать. Туман Дола приходит сюда пить.'),
    ('Вересковый Простор', 18.0, 21.0, 'heath', 0, 'Открытые пустоши, где ходят обозы, сухопутные шайки и одинокие котлы, сбежавшие с верфи.'),
    ('Плавучие Камни', 36.0, 28.6, 'sky', 0, 'Рой малых летучих скал. Каждая уверена, что именно она тут главная.'),
    # terra incognita
    ('Ледяные Зубцы', 24.0, -2.2, 'mountains', 0, 'Горы за Хребтом, где грозы зимуют и линяют. Пики стучат друг о друга, когда холодно.'),
    ('Стылое озеро', 18.0, -1.9, 'lake', 0, 'Озеро, которое замерзает от удивления каждый раз, когда к нему кто-то приходит.'),
    ('Шиповые Холмы', -2.2, 15.0, 'forest', 90, 'Колючие холмы на западе. Шипы здесь растут даже на камнях и, по слухам, на долгах.'),
    ('Кладбище Кораблей', 19.0, 31.6, 'wrecks', 0, 'Сюда падают корабли, которые не долетели. Некоторые до сих пор пытаются взлететь по ночам.'),
    ('За Грозовым Валом', 41.6, 20.0, 'sky', 90, 'Небо по ту сторону бури. Говорят, там летают острова, которые ещё никто не успел присвоить.'),
]
regions = [{'name': n, 'x': x + OX, 'y': y + OY, 'kind': k, 'angle': a, 'desc': d} for n, x, y, k, a, d in REGIONS]

ts = ("// AUTO-GENERATED by scripts/generate_landscape.py (map) on top of scripts/generate_world.py (Masters, economics) — do not edit by hand.\n"
      "// Professions/economics from The Tale economic.xls; Masters' names by pynames.\n"
      "// Source: The Tale (https://github.com/the-tale), BSD-3-Clause, Copyright (c) 2012 Yaletski Aliaksei. See NOTICE.md.\n"
      "// Map: pointy-top hexes in odd-r offset coordinates (odd rows shifted half a cell east).\n"
      "/* eslint-disable */\n"
      "/** race = the largest people of the city; races = shares of all its peoples (sum 1) */\n"
      "export interface PlaceDef { id: number; name: string; forms: string[]; x: number; y: number; race: string; races: Record<string, number>; size: number; persons: number[]; desc?: string }\n"
      "export interface PersonDef { id: number; place: number; name: string[]; gender: 'm' | 'f'; race: string; type: string }\n"
      "export interface RoadDef { id: number; a: number; b: number; path: string; length: number }\n"
      "export interface RegionDef { name: string; x: number; y: number; kind: string; angle: number; desc: string }\n"
      "export interface RiverDef { name: string; cells: [number, number][] }\n"
      f"export const MAP_W = {W};\nexport const MAP_H = {H};\n"
      "/** cells known at the start (x0, y0, x1, y1), the rest is opened by heroes */\n"
      f"export const KNOWN0: [number, number, number, number] = {json.dumps(KNOWN)};\n"
      f"export const TERRAINS: string[] = {json.dumps(TERRAINS)};\n"
      f"export const TERRAIN: number[][] = {json.dumps([[TI[t] for t in row] for row in terrain], separators=(',', ':'))};\n"
      f"export const RIVERS: RiverDef[] = {json.dumps(rivers, ensure_ascii=False, separators=(',', ':'))};\n"
      f"export const PLACES: PlaceDef[] = {json.dumps(places, ensure_ascii=False)};\n"
      f"export const PERSONS: PersonDef[] = {json.dumps(persons, ensure_ascii=False)};\n"
      f"export const ROADS: RoadDef[] = {json.dumps(roads, ensure_ascii=False)};\n"
      f"export const REGIONS: RegionDef[] = {json.dumps(regions, ensure_ascii=False)};\n"
      "/** old city names (saved heroes, diaries) -> city id */\n"
      f"export const LEGACY_NAMES: Record<string, number> = {json.dumps(legacy, ensure_ascii=False)};\n"
      "/** cities v2: version of the city layout, v1 city id -> city id, v1 Master id -> Master id (-1: left the stage) */\n"
      f"export const CITY_LAYOUT = 2;\n"
      f"export const OLD_PLACE_TO_NEW: number[] = {json.dumps(old_to_new)};\n"
      f"export const CITY_KEPT_FROM: number[] = {json.dumps([m[0] for m in MERGE])};\n"
      f"export const OLD_PERSON_TO_NEW: number[] = {json.dumps(person_to_new)};\n"
      "/** how peoples get along: 1 friends, 0 neutral, -1 not (cities only mix peoples with >= 0) */\n"
      f"export const RACE_RELATIONS: Record<string, Record<string, number>> = {json.dumps(RACE_RELATIONS)};\n"
      f"export const WORLD_BALANCE: Record<string, any> = {BALANCE_SRC};\n"
      f"export const ECONOMIC: Record<string, Record<string, Record<string, number>>> = {ECONOMIC_SRC};\n")
open(OUT, 'w', encoding='utf-8').write(ts)

from collections import Counter
print(len(places), 'places', len(roads), 'roads', 'lengths', sorted(r['length'] for r in roads))
print('rivers', [(r['name'], len(r['cells'])) for r in rivers])
print(Counter(t for row in terrain for t in row).most_common())
SYM = {'SKY': ' ', 'STORM': '%', 'FLOATING_ROCK': 'o', 'CLIFF': '|', 'MOUNTAINS': '^', 'HILLS': 'n', 'PUMICE': ':', 'HEATH': '.',
       'FOREST': 't', 'DARK_FOREST': 'T', 'SWAMP': '~', 'MIST': '=', 'RIVER': 'r', 'FALLS': 'V', 'LAKE': 'O', 'WRECKS': 'w'}
for y, row in enumerate(terrain):
    print((' ' if y & 1 else '') + ' '.join('@' if (x, y) in city_at else SYM[t] for x, t in enumerate(row)))
