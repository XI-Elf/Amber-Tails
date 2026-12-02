"""Landscape of Amber Tails: the Amber Ledge, a land that ends at a cliff over the open sky.

Replaces the map part of api/_lib/world_data.ts (terrain, city names and positions, roads, region labels)
and keeps what the world rules depend on: the same 16 cities with the same ids, races and sizes,
the same Masters (PERSONS), balance constants and economic tables. So the shared world row in the
database (arrays indexed by city id) stays valid after the switch.

Usage: python3 -I scripts/generate_landscape.py   (no dependencies, deterministic)
"""
import heapq, json, math, os, random, re

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(root, 'api', '_lib', 'world_data.ts')
src = open(OUT, encoding='utf-8').read()
def const(name):
    m = re.search(r'^export const %s[^=]*= (.*);$' % name, src, re.M)
    return m.group(1)
OLD_PLACES = json.loads(const('PLACES'))
OLD_LEGACY = json.loads(const('LEGACY_NAMES')) if 'LEGACY_NAMES' in src else {}
PERSONS_SRC, BALANCE_SRC, ECONOMIC_SRC = const('PERSONS'), const('WORLD_BALANCE'), const('ECONOMIC')

W, H = 40, 30
rnd = random.Random(20261130)

# ---------- terrain types ----------
TERRAINS = ['SKY', 'STORM', 'FLOATING_ROCK', 'CLIFF', 'MOUNTAINS', 'HILLS', 'PUMICE', 'HEATH',
            'FOREST', 'DARK_FOREST', 'SWAMP', 'MIST', 'RIVER', 'FALLS']
TI = {t: i for i, t in enumerate(TERRAINS)}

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

ISLANDS = [  # floating rocks: x, y, radius
    (35, 11, 1.9), (37, 22, 1.6), (34, 4, 1.0), (36, 16, 0.9), (33, 27, 1.0), (37, 7, 0.8), (35, 25, 0.7), (33, 21, 0.7), (34, 15, 0.6),
]
RIVER = [(17, 4), (17, 8), (19, 11), (21, 15), (24, 16), (27, 18), (32, 19)]

terrain = [['HEATH'] * W for _ in range(H)]
for y in range(H):
    e = edge(y)
    for x in range(W):
        if x > e:
            t = 'SKY'
            if x >= 39 - (noise(x, y, 3, 2) > 0.6) or blob(x, y, 39.5, 17, 2.6, 0.5, 3) < 1: t = 'STORM'
            if any(blob(x, y, ix, iy, r, 0.3, 4) < 1 for ix, iy, r in ISLANDS): t = 'FLOATING_ROCK'
            terrain[y][x] = t
            continue
        if x > e - 1: terrain[y][x] = 'CLIFF'; continue
        t = 'HEATH'
        if blob(x, y, 9, 12, 10.5, 0.4, 5) < 1 or blob(x, y, 15, 17, 4.5, 0.4, 5) < 1: t = 'FOREST'
        if blob(x, y, 7, 10, 6.0, 0.45, 6) < 1 or blob(x, y, 3, 17, 3.0, 0.4, 6) < 1: t = 'DARK_FOREST'
        if blob(x, y, 26, 21, 3.2, 0.4, 8) < 1: t = 'HILLS'
        if blob(x, y, 27, 10, 4.6, 0.45, 9) < 1: t = 'PUMICE'
        if blob(x, y, 9, 25, 6.0, 0.4, 10) < 1 or blob(x, y, 16, 27, 3.2, 0.4, 10) < 1: t = 'SWAMP'
        if blob(x, y, 23, 25, 3.6, 0.45, 11) < 1: t = 'MIST'
        # mountains: a ridge along the north, hills on its southern slope
        ridge = abs(y - (2.2 + 1.6 * math.sin(x * 0.45))) + (noise(x, y, 2.5, 12) - 0.5) * 3
        if 10 <= x <= 29 + (noise(x, y, 3, 13) > 0.5):
            if ridge < 1.8: t = 'MOUNTAINS'
            elif ridge < 3.4 and t not in ('PUMICE',): t = 'HILLS'
        terrain[y][x] = t

def line(a, b):
    (x0, y0), (x1, y1) = a, b
    cells = []
    x, y = x0, y0
    while (x, y) != (x1, y1):
        cells.append((x, y))
        dx, dy = x1 - x, y1 - y
        if abs(dx) >= abs(dy): x += 1 if dx > 0 else -1
        else: y += 1 if dy > 0 else -1
    return cells + [(x1, y1)]
river_cells = []
for a, b in zip(RIVER, RIVER[1:]): river_cells += line(a, b)
for x, y in river_cells:
    if terrain[y][x] in ('SKY', 'STORM', 'FLOATING_ROCK'): break
    if terrain[y][x] == 'CLIFF': terrain[y][x] = 'FALLS'; break
    terrain[y][x] = 'RIVER'

# ---------- cities: same ids, races and sizes as before; new names and places ----------
# id: name, genitive, prepositional, x, y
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
places = []
legacy = dict(OLD_LEGACY)
for old in OLD_PLACES:
    name, gen, prep, x, y = NEW[old['id']]
    if old['name'] != name: legacy[old['name']] = old['id']
    places.append({'id': old['id'], 'name': name, 'forms': [name, gen, prep], 'x': x, 'y': y,
                   'race': old['race'], 'size': old['size'], 'persons': old['persons'], 'desc': DESC[old['id']]})
for p in places:  # a city stands on solid ground: no city in open sky, river or storm
    t = terrain[p['y']][p['x']]
    assert t not in ('SKY', 'STORM'), (p['name'], t)
    if t in ('RIVER', 'FALLS', 'CLIFF') and p['id'] not in (5, 15): terrain[p['y']][p['x']] = 'HEATH'

# ---------- roads and air lanes ----------
COST = {'SKY': 3, 'STORM': 25, 'FLOATING_ROCK': 2, 'CLIFF': 5, 'MOUNTAINS': 7, 'HILLS': 2, 'PUMICE': 1.5, 'HEATH': 1,
        'FOREST': 1.6, 'DARK_FOREST': 2.6, 'SWAMP': 2.6, 'MIST': 1.6, 'RIVER': 4, 'FALLS': 12}
city_at = {(p['x'], p['y']): p['id'] for p in places}
def path(a, b):
    sx, sy, gx, gy = a['x'], a['y'], b['x'], b['y']
    best = {(sx, sy): 0}; prev = {}; q = [(0, sx, sy)]
    while q:
        d, x, y = heapq.heappop(q)
        if (x, y) == (gx, gy): break
        if d > best[(x, y)]: continue
        for dx, dy, ch in ((1, 0, 'r'), (-1, 0, 'l'), (0, 1, 'd'), (0, -1, 'u')):
            nx, ny = x + dx, y + dy
            if not (0 <= nx < W and 0 <= ny < H): continue
            if (nx, ny) in city_at and (nx, ny) != (gx, gy): continue
            nd = d + COST[terrain[ny][nx]]
            if nd < best.get((nx, ny), 1e9):
                best[(nx, ny)] = nd; prev[(nx, ny)] = (x, y, ch); heapq.heappush(q, (nd, nx, ny))
    s, cur = '', (gx, gy)
    while cur != (sx, sy):
        px, py, ch = prev[cur]; s = ch + s; cur = (px, py)
    return s
pairs = sorted((math.hypot(a['x'] - b['x'], a['y'] - b['y']), a['id'], b['id']) for a in places for b in places if a['id'] < b['id'])
parent = list(range(len(places)))
def find(i):
    while parent[i] != i: i = parent[i]
    return i
edges = set()
for d, a, b in pairs:
    if find(a) != find(b): parent[find(a)] = find(b); edges.add((a, b))
for p in places:
    near = sorted((math.hypot(p['x'] - o['x'], p['y'] - o['y']), o['id']) for o in places if o['id'] != p['id'])[:2]
    for d, o in near:
        if d < 9: edges.add(tuple(sorted((p['id'], o))))
roads = []
for a, b in sorted(edges):
    pa = path(places[a], places[b])
    roads.append({'id': len(roads), 'a': a, 'b': b, 'path': pa, 'length': len(pa)})

# ---------- region labels ----------
# name, x, y (label centre, in cells), kind, angle, description
REGIONS = [
    ('Небесная Пучина', 35.4, 14.3, 'sky', 0, 'Бездонное небо за Срывом. Упавшее туда считается списанным, кроме долгов: долги возвращаются сами.'),
    ('Грозовой Вал', 38.9, 16.5, 'storm', 90, 'Вечная стена туч. Капитаны прячут в ней добычу, а гроза ведёт учёт и берёт десятину.'),
    ('Великий Срыв', 32.4, 5.5, 'cliff', 80, 'Отвесная кромка земли. Под ней только облака, на уступах гнездятся причалы, а таблички «Осторожно, край» давно украдены.'),
    ('Хребет Старого Грома', 19.5, 1.4, 'mountains', 0, 'Северные пики, где выращивают грозы. Старый Гром, говорят, до сих пор числится в них на полставки.'),
    ('Пемзовые Пустоши', 26.5, 11.3, 'pumice', 0, 'Камни здесь легче воздуха, если их правильно обидеть. Из них делают летучие кили.'),
    ('Смоляная Чаща', 8.5, 13.5, 'forest', 0, 'Тёмный лес смоляных великанов. Тропы переставляются за ночь, а деревья держат профсоюз.'),
    ('Ржавые Трясины', 8.6, 28.3, 'swamp', 0, 'Бурая вода с запахом железа. Тут лежат обломки упавших кораблей, и некоторые ещё дышат.'),
    ('Молочный Дол', 23.5, 27.6, 'mist', 0, 'Низина, где туман стоит по пояс и требует, чтобы к нему обращались на «вы».'),
    ('река Медвянка', 24.4, 15.4, 'river', 18, 'Сладковатая река от гор к Срыву. В Пучину она падает бесконечно и, кажется, получает от этого удовольствие.'),
    ('Вересковый Простор', 18.0, 21.0, 'heath', 0, 'Открытые пустоши, где ходят обозы, сухопутные шайки и одинокие котлы, сбежавшие с верфи.'),
    ('Плавучие Камни', 36.0, 28.6, 'sky', 0, 'Рой малых летучих скал. Каждая уверена, что именно она тут главная.'),
]
regions = [{'name': n, 'x': x, 'y': y, 'kind': k, 'angle': a, 'desc': d} for n, x, y, k, a, d in REGIONS]

ts = ("// AUTO-GENERATED by scripts/generate_landscape.py (map) on top of scripts/generate_world.py (Masters, economics) — do not edit by hand.\n"
      "// Professions/economics from The Tale economic.xls; Masters' names by pynames.\n"
      "// Source: The Tale (https://github.com/the-tale), BSD-3-Clause, Copyright (c) 2012 Yaletski Aliaksei. See NOTICE.md.\n"
      "/* eslint-disable */\n"
      "export interface PlaceDef { id: number; name: string; forms: string[]; x: number; y: number; race: string; size: number; persons: number[]; desc?: string }\n"
      "export interface PersonDef { id: number; place: number; name: string[]; gender: 'm' | 'f'; race: string; type: string }\n"
      "export interface RoadDef { id: number; a: number; b: number; path: string; length: number }\n"
      "export interface RegionDef { name: string; x: number; y: number; kind: string; angle: number; desc: string }\n"
      f"export const MAP_W = {W};\nexport const MAP_H = {H};\n"
      f"export const TERRAINS: string[] = {json.dumps(TERRAINS)};\n"
      f"export const TERRAIN: number[][] = {json.dumps([[TI[t] for t in row] for row in terrain], separators=(',', ':'))};\n"
      f"export const PLACES: PlaceDef[] = {json.dumps(places, ensure_ascii=False)};\n"
      f"export const PERSONS: PersonDef[] = {PERSONS_SRC};\n"
      f"export const ROADS: RoadDef[] = {json.dumps(roads, ensure_ascii=False)};\n"
      f"export const REGIONS: RegionDef[] = {json.dumps(regions, ensure_ascii=False)};\n"
      "/** old city names (saved heroes, diaries) -> city id */\n"
      f"export const LEGACY_NAMES: Record<string, number> = {json.dumps(legacy, ensure_ascii=False)};\n"
      f"export const WORLD_BALANCE: Record<string, any> = {BALANCE_SRC};\n"
      f"export const ECONOMIC: Record<string, Record<string, Record<string, number>>> = {ECONOMIC_SRC};\n")
open(OUT, 'w', encoding='utf-8').write(ts)

from collections import Counter
print(len(places), 'places', len(roads), 'roads', 'lengths', sorted(r['length'] for r in roads))
print(Counter(t for row in terrain for t in row).most_common())
SYM = {'SKY': ' ', 'STORM': '%', 'FLOATING_ROCK': 'o', 'CLIFF': '|', 'MOUNTAINS': '^', 'HILLS': 'n', 'PUMICE': ':', 'HEATH': '.',
       'FOREST': 't', 'DARK_FOREST': 'T', 'SWAMP': '~', 'MIST': '=', 'RIVER': 'r', 'FALLS': 'V'}
for y, row in enumerate(terrain):
    print(''.join('@' if (x, y) in city_at else SYM[t] for x, t in enumerate(row)))
