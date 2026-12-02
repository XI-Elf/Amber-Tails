"""Generate the shared world of Amber Tails: map terrain, places (cities), persons (Masters) and roads.

Ported from The Tale (https://github.com/the-tale, BSD-3-Clause, Copyright (c) 2012-2017 Yaletski Aliaksei):
- terrain: the real `deworld` generator driven by the power points of the-tale/game/map/generator/power_points.py
  (race of a city and of its Masters shapes height/vegetation/soil/temperature/wetness around it),
  biomes are chosen by the priority tables of the-tale/game/map/fixtures/bioms.xls (biomes.py);
- persons: profession chosen by the race weights of the-tale/game/persons/fixtures/economic.xls,
  names by `pynames` (same author, BSD-3) with all Russian case forms, as in the-tale/game/names.py;
- city/Master economics: tables of economic.xls are exported to data/the-tale/economic.json.
City names and positions are ours: the real map of The Tale lived only in its database.

NOTE: the map, city names and roads are now made by scripts/generate_landscape.py; run it after this script.

Usage (offline, results are committed):
  pip install xlrd six
  python3 -I scripts/generate_world.py <folder with clones of deworld and pynames>
Writes data/the-tale/economic.json, data/the-tale/biomes.json, api/_lib/world_data.ts.
"""
import json, math, os, random, sys, types, heapq

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1]
# pynames needs `unicodecsv`; the stdlib csv is enough on python 3
shim = types.ModuleType('unicodecsv'); import csv as _csv
shim.DictReader = lambda f, encoding=None, **kw: _csv.DictReader(f, **kw); sys.modules['unicodecsv'] = shim
sys.path[:0] = [os.path.join(SRC, 'deworld'), os.path.join(SRC, 'pynames')]
import deworld
from deworld import layers as dl, normalizers as dn, power_points as dp
import pynames
from pynames.generators import elven, mongolian, scandinavian, korean, russian
import xlrd

FIX = os.path.join(root, 'data', 'the-tale', 'raw', 'fixtures')
D = os.path.join(root, 'data', 'the-tale')
random.seed(20261128)

# ---------- fixtures -> json ----------
def sheet(path, idx):
    s = xlrd.open_workbook(path).sheet_by_index(idx)
    return [s.row_values(r) for r in range(s.nrows)]

def table(rows, header_row, first_col):
    head = rows[header_row]
    res = {}
    for r in rows[header_row + 1:]:
        if not r[first_col]:
            continue
        res[r[first_col]] = {str(head[i]) if not isinstance(head[i], float) else round(head[i], 1): float(r[i])
                             for i in range(first_col + 1, len(head)) if head[i] != ''}
    return res

eco_path = os.path.join(FIX, 'game_persons', 'economic.xls')
economic = {'PROFESSION_TO_RACE': table(sheet(eco_path, 0), 0, 0),
            'PROFESSION_TO_ECONOMIC': table(sheet(eco_path, 1), 0, 0),
            'PROFESSION_TO_SPECIALIZATIONS': table(sheet(eco_path, 2), 0, 0)}
json.dump(economic, open(os.path.join(D, 'economic.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

bio_path = os.path.join(FIX, 'game_map', 'bioms.xls')
TERRAINS = [t['name'] for t in json.load(open(os.path.join(D, 'enums', 'game.map.relations.json'), encoding='utf-8'))['TERRAIN']]
def biome_sheet(idx, header_row):
    rows = sheet(bio_path, idx)
    t = table(rows, header_row, 1)
    # names in the xls are cut to 14 chars by our printing only; map them to full terrain ids by prefix
    return {next(x for x in TERRAINS if x.startswith(k) or k.startswith(x)): v for k, v in t.items()}
wb = xlrd.open_workbook(bio_path)
biomes = {}
for idx, s in enumerate(wb.sheets()):
    rows = [s.row_values(r) for r in range(s.nrows)]
    hr = next(i for i, r in enumerate(rows) if any(x != '' for x in r[2:]))
    biomes[['height', 'temperature', 'wetness', 'vegetation', 'soil'][idx]] = biome_sheet(idx, hr)
json.dump(biomes, open(os.path.join(D, 'biomes.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# ---------- places (ours) ----------
W, H = 40, 30
# name, x, y, race, size, genitive, prepositional
PLACES = [
    ('Смолград', 19, 14, 'HUMAN', 6, 'Смолграда', 'Смолграде'),
    ('Янтарная Гавань', 32, 22, 'HUMAN', 5, 'Янтарной Гавани', 'Янтарной Гавани'),
    ('Медовый Брод', 12, 18, 'HUMAN', 4, 'Медового Брода', 'Медовом Броде'),
    ('Каменный Улей', 27, 6, 'DWARF', 4, 'Каменного Улья', 'Каменном Улье'),
    ('Тихоречье', 8, 9, 'ELF', 3, 'Тихоречья', 'Тихоречье'),
    ('Сосновый Вал', 24, 20, 'HUMAN', 3, 'Соснового Вала', 'Сосновом Валу'),
    ('Звонница', 15, 6, 'HUMAN', 3, 'Звонницы', 'Звоннице'),
    ('Железная Пасть', 34, 9, 'DWARF', 3, 'Железной Пасти', 'Железной Пасти'),
    ('Лунный Дол', 4, 15, 'ELF', 2, 'Лунного Дола', 'Лунном Доле'),
    ('Гнилая Топь', 9, 25, 'GOBLIN', 2, 'Гнилой Топи', 'Гнилой Топи'),
    ('Клыкастый Яр', 29, 15, 'ORC', 3, 'Клыкастого Яра', 'Клыкастом Яре'),
    ('Пепельник', 36, 15, 'ORC', 2, 'Пепельника', 'Пепельнике'),
    ('Солеварня', 18, 25, 'GOBLIN', 2, 'Солеварни', 'Солеварне'),
    ('Лисий Хвост', 21, 3, 'ELF', 2, 'Лисьего Хвоста', 'Лисьем Хвосте'),
    ('Ворожеево', 3, 4, 'HUMAN', 1, 'Ворожеева', 'Ворожееве'),
    ('Туманный Мыс', 37, 27, 'GOBLIN', 1, 'Туманного Мыса', 'Туманном Мысе'),
]
RACES = ['HUMAN', 'ELF', 'ORC', 'GOBLIN', 'DWARF']
PLACE_MAX_PERSONS = [0, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]  # balance.PLACE_MAX_PERSONS

# ---------- persons ----------
GEN = {'HUMAN': russian.PaganNamesGenerator(), 'ELF': elven.DnDNamesGenerator(), 'ORC': mongolian.MongolianNamesGenerator(),
       'GOBLIN': korean.KoreanNamesGenerator(), 'DWARF': scandinavian.ScandinavianNamesGenerator()}
used = set()
def person_name(race, gender):
    g = pynames.GENDER.MALE if gender == 'm' else pynames.GENDER.FEMALE
    for _ in range(50):
        n = GEN[race].get_name(genders=[g]).get_forms_for(gender=g, language=pynames.LANGUAGE.RU)
        if n[0] not in used:
            used.add(n[0]); return n[:6]
    return n[:6]

prof_race = economic['PROFESSION_TO_RACE']
PROFS = list(prof_race.keys())
places, persons = [], []
for pid, (name, x, y, race, size, gen, prep) in enumerate(PLACES):
    n = max(2, PLACE_MAX_PERSONS[size])
    taken = set()
    ids = []
    for k in range(n):
        prace = race if k == 0 or random.random() < 0.6 else random.choice(RACES)
        choices = [p for p in PROFS if p not in taken]
        weights = [prof_race[p][prace] for p in choices]
        prof = random.choices(choices, weights)[0]
        taken.add(prof)
        gender = random.choice('mf')
        persons.append({'id': len(persons), 'place': pid, 'name': person_name(prace, gender), 'gender': gender, 'race': prace, 'type': prof})
        ids.append(len(persons) - 1)
    places.append({'id': pid, 'name': name, 'forms': [name, gen, prep], 'x': x, 'y': y, 'race': race, 'size': size, 'persons': ids})

# ---------- terrain: deworld + The Tale power points ----------
def height_power(borders, pp):
    def f(world, x, y):
        h = world.layer_height.data[y][x]
        if h < borders[0]: return (0.0, abs(borders[0] - h) * pp)
        if h > borders[1]: return (abs(borders[1] - h) * pp, 0.0)
        opt = (borders[0] + borders[1]) / 2
        if h < opt: return (0.0, abs(borders[0] - h) / 2 * pp)
        if h > opt: return (abs(borders[1] - h) / 2 * pp, 0.0)
        return (0.0, 0.0)
    return f

class Obj:
    def __init__(self, uid, x, y, r, oid): self.uid, self.x, self.y, self.r, self.id = uid, x, y, r, oid

def circle_height(o, borders, pp):
    return dp.CircleAreaPoint(layer_type=dl.LAYER_TYPE.HEIGHT, name='height_circle_' + o.uid, x=o.x, y=o.y, radius=max(o.r, 1),
                              power=height_power(borders, pp), default_power=(0.0, 0.0), normalizer=dn.linear_2)
def arrow_height(o, borders, pp):
    dist = sorted((math.hypot(o.x - p['x'], o.y - p['y']), p) for p in places if p['id'] != o.id)
    arrows = []
    for d, p in dist[:2]:
        a = dp.ArrowAreaPoint.Arrow(angle=math.atan2(p['y'] - o.y, p['x'] - o.x), length=max(o.r, 1), width=max(o.r // 3, 1))
        arrows += [a, a.rounded_arrow]
    return dp.ArrowAreaPoint(layer_type=dl.LAYER_TYPE.HEIGHT, name='height_arrow_' + o.uid, x=o.x, y=o.y, power=height_power(borders, pp),
                             default_power=(0.0, 0.0), length_normalizer=dn.linear_2, width_normalizer=dn.linear_2, arrows=arrows)
def circle(layer, kind, o, power, normalizer, default=None):
    kw = {} if default is None else {'default_power': default}
    return dp.CircleAreaPoint(layer_type=layer, name=kind + '_' + o.uid, x=o.x, y=o.y, radius=max(o.r, 1), power=power, normalizer=normalizer, **kw)
def veg(o, p, pp): return circle(dl.LAYER_TYPE.VEGETATION, 'vegetation', o, (p[0] * pp, p[1] * pp), dn.linear_2, (0.0, 0.0))
def soil(o, p, pp): return circle(dl.LAYER_TYPE.SOIL, 'soil', o, p * pp, dn.linear, 0.0)
def temp(o, p, pp): return circle(dl.LAYER_TYPE.TEMPERATURE, 'temperature', o, p * pp, dn.linear)
def wet(o, p, pp): return circle(dl.LAYER_TYPE.WETNESS, 'wetness', o, p * pp, dn.linear)

def race_points(o, race, pp):
    if race == 'HUMAN': return [circle_height(o, (-0.2, 0.2), pp), veg(o, (0.6, -0.3), pp), soil(o, 0.2, pp), wet(o, -0.05, pp)]
    if race == 'ELF': return [circle_height(o, (0.0, 0.5), pp), veg(o, (-0.2, 1.0), pp), soil(o, 0.1, pp), temp(o, 0.1, pp), wet(o, 0.1, pp)]
    if race == 'ORC': return [circle_height(o, (-0.2, 0.3), pp), veg(o, (-0.3, -0.5), pp), temp(o, 0.3, pp), wet(o, -0.5, pp)]
    if race == 'GOBLIN': return [circle_height(o, (-0.7, -0.3), pp), veg(o, (0.2, 0.0), pp), soil(o, -0.2, pp), temp(o, 0.2, pp), wet(o, 0.4, pp)]
    if race == 'DWARF': return [arrow_height(o, (1.0, 1.0), pp), temp(o, 0.1, pp), veg(o, (0.0, -0.1), pp), wet(o, -0.1, pp)]

def default_points():
    r = int(math.hypot(W, H) / 2)
    mk = lambda layer, name, power, **kw: dp.CircleAreaPoint(layer_type=layer, name=name, x=W // 2, y=H // 2, power=power, radius=r, normalizer=dn.equal, **kw)
    return [mk(dl.LAYER_TYPE.TEMPERATURE, 'default_temperature', 0.5), mk(dl.LAYER_TYPE.WETNESS, 'default_wetness', 0.6),
            mk(dl.LAYER_TYPE.VEGETATION, 'default_vegetation', (0.25, 0.25), default_power=(0.0, 0.0)), mk(dl.LAYER_TYPE.SOIL, 'default_soil', 0.3)]

# Wild lands between cities (ours): the same deworld point types, so the map is not one big meadow.
# name, x, y, radius, height borders, vegetation (grass, forest), wetness, temperature
NATURE = [
    ('west_sea', 0, 22, 7, (-1.0, -0.8), (-1.0, -1.0), 0.3, 0.0),
    ('south_bay', 30, 29, 6, (-1.0, -0.7), (-1.0, -1.0), 0.3, 0.0),
    ('east_sea', 39, 20, 4, (-1.0, -0.6), (-1.0, -1.0), 0.2, 0.0),
    ('lake', 15, 11, 2, (-0.9, -0.6), (-1.0, -1.0), 0.2, 0.0),
    ('north_ridge', 31, 3, 6, (0.8, 1.0), (-0.3, -0.3), -0.1, -0.2),
    ('west_hills', 2, 9, 4, (0.3, 0.5), (0.0, 0.5), 0.1, -0.1),
    ('ash_waste', 37, 13, 4, (0.0, 0.3), (-0.6, -0.6), -0.5, 0.3),
    ('sand_south', 23, 27, 3, (0.0, 0.2), (-0.5, -0.5), -0.5, 0.3),
    ('marsh', 7, 27, 4, (-0.3, -0.1), (0.3, 0.3), 0.6, 0.1),
    ('deep_forest', 9, 3, 4, (0.0, 0.3), (-0.2, 1.0), 0.2, 0.0),
    ('east_forest', 24, 11, 3, (0.1, 0.4), (-0.2, 0.8), 0.1, 0.0),
    ('central_hills', 22, 17, 2, (0.3, 0.5), (0.2, 0.0), 0.0, 0.0),
]
def nature_points():
    pts = []
    for name, x, y, r, hb, vg, wt, tp in NATURE:
        o = Obj('nature_' + name, x, y, r, -1)
        pts += [circle_height(o, hb, 1.0), veg(o, vg, 1.0), wet(o, wt, 1.0)]
        if tp: pts.append(temp(o, tp, 1.0))
    return pts

world = deworld.World(w=W, h=H, config=deworld.BaseConfig)
for pt in default_points() + nature_points(): world.add_power_point(pt)
for p in places:
    # terrain radius = size*0.5 + size*culture*0.5 (places/objects.py), culture ~ 1 at start
    r = int(round(p['size'] * 0.5 + p['size'] * 1.0 * 0.5)) + 1
    for pt in race_points(Obj('place_%d_' % p['id'], p['x'], p['y'], r, p['id']), p['race'], 1.0): world.add_power_point(pt)
    for race in RACES:  # race percents of the city: masters' races
        share = sum(1 for i in p['persons'] if persons[i]['race'] == race) / len(p['persons'])
        if share:
            for pt in race_points(Obj('place_%d_race_%s' % (p['id'], race), p['x'], p['y'], r, p['id']), race, share * 0.5): world.add_power_point(pt)
    for i in p['persons']:  # person terrain power 0.1 (persons/objects.py)
        for pt in race_points(Obj('person_%d_' % i, p['x'], p['y'], r, p['id']), persons[i]['race'], 0.1): world.add_power_point(pt)

def mid(left, right, x, lv, rv): return lv if left == right else (rv - lv) * (x - left) / (right - left) + lv
def cell_mid(t, value, lo, hi, data):
    left = max(lo, math.floor(value * 10) / 10.0); right = min(hi, math.ceil(value * 10) / 10.0)
    left, right = round(left, 1), round(right, 1)
    return mid(left, right, value, data[t][left], data[t][right])
VEG = {dl.VEGETATION_TYPE.DESERT: 'DESERT', dl.VEGETATION_TYPE.GRASS: 'GRASS', dl.VEGETATION_TYPE.FOREST: 'FOREST'}
def biome_points(t, c):
    return (cell_mid(t, c.height, -1, 1, biomes['height']) + cell_mid(t, c.mid_temperature if False else c.temperature, 0, 1, biomes['temperature'])
            + cell_mid(t, c.wetness, 0, 1, biomes['wetness']) + biomes['vegetation'][t][VEG[c.vegetation]] + cell_mid(t, c.soil, 0, 1, biomes['soil']))

STEPS = int(os.environ.get("STEPS", 400))  # The Tale runs one step per game hour, so a living map had thousands of steps
for s in range(STEPS):
    world.do_step()
terrain = [[max(TERRAINS, key=lambda t: biome_points(t, world.cell_info(x, y))) for x in range(W)] for y in range(H)]
TI = {t: i for i, t in enumerate(TERRAINS)}

# ---------- roads ----------
def cost(x, y):
    t = terrain[y][x]
    if t.startswith('WATER_DEEP'): return 12
    if t.startswith('WATER'): return 6
    if t == 'MOUNTAINS_HIGH': return 10
    if t.startswith('MOUNTAINS'): return 5
    if t.startswith('HILLS'): return 2
    if 'SWAMP' in t or t == 'PLANE_MUD': return 2.5
    return 1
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
            if (nx, ny) in city_at and (nx, ny) != (gx, gy): continue  # roads must not pass through cities
            nd = d + cost(nx, ny)
            if nd < best.get((nx, ny), 1e9):
                best[(nx, ny)] = nd; prev[(nx, ny)] = (x, y, ch); heapq.heappush(q, (nd, nx, ny))
    s, cur = '', (gx, gy)
    while cur != (sx, sy):
        px, py, ch = prev[cur]; s = ch + s; cur = (px, py)
    return s
# Kruskal MST on euclid distance + each city to its nearest neighbour + a few shortcuts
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

# ---------- balance constants used by the world (evaluated from data/the-tale/balance.json) ----------
ns = {'math': math, 'speed_from_safety': lambda danger, bpt: -danger / ((bpt + danger) * (1 - bpt))}
for b in json.load(open(os.path.join(D, 'balance.json'), encoding='utf-8')):
    try: ns[b['name']] = eval(b['expr'], ns)
    except Exception: pass
WB = {k: ns[k] for k in sorted(ns) if not k.startswith('__') and isinstance(ns[k], (int, float, list)) and not isinstance(ns[k], bool)
      and any(k.startswith(p) for p in ('PLACE_', 'CELL_', 'WHILD_', 'TRANSPORT_', 'RESOURCE_', 'BATTLES_PER_TURN', 'MAX_PRODUCTION_FROM_TAX',
                                         'PERSON_', 'JOB_', 'ROAD_', 'BUILDING_', '_SAFETY_TO_TRANSPORT', '_STABILITY'))}

# ---------- output ----------
data = {'w': W, 'h': H, 'terrains': TERRAINS, 'terrain': [[TI[t] for t in row] for row in terrain],
        'places': places, 'persons': persons, 'roads': roads}
ts = ("// AUTO-GENERATED by scripts/generate_world.py — do not edit by hand.\n"
      "// Terrain by deworld + The Tale map power points; professions/economics from The Tale economic.xls; names by pynames.\n"
      "// Source: The Tale (https://github.com/the-tale), BSD-3-Clause, Copyright (c) 2012 Yaletski Aliaksei. See NOTICE.md.\n"
      "/* eslint-disable */\n"
      "export interface PlaceDef { id: number; name: string; forms: string[]; x: number; y: number; race: string; size: number; persons: number[] }\n"
      "export interface PersonDef { id: number; place: number; name: string[]; gender: 'm' | 'f'; race: string; type: string }\n"
      "export interface RoadDef { id: number; a: number; b: number; path: string; length: number }\n"
      f"export const MAP_W = {W};\nexport const MAP_H = {H};\n"
      f"export const TERRAINS: string[] = {json.dumps(TERRAINS)};\n"
      f"export const TERRAIN: number[][] = {json.dumps(data['terrain'], separators=(',', ':'))};\n"
      f"export const PLACES: PlaceDef[] = {json.dumps(places, ensure_ascii=False)};\n"
      f"export const PERSONS: PersonDef[] = {json.dumps(persons, ensure_ascii=False)};\n"
      f"export const ROADS: RoadDef[] = {json.dumps(roads, ensure_ascii=False)};\n"
      f"export const WORLD_BALANCE: Record<string, any> = {json.dumps(WB)};\n"
      f"export const ECONOMIC: Record<string, Record<string, Record<string, number>>> = {json.dumps(economic, ensure_ascii=False)};\n")
open(os.path.join(root, 'api', '_lib', 'world_data.ts'), 'w', encoding='utf-8').write(ts)
from collections import Counter
print(len(places), 'places', len(persons), 'persons', len(roads), 'roads')
print(Counter(t for row in terrain for t in row).most_common())
for row in terrain:
    print(''.join({'W': '~', 'M': '^', 'P': '.', 'H': 'n'}[t[0]] if (x, y) not in city_at else 'O' for x, t in [(x, t) for x, t in enumerate(row)] for y in [terrain.index(row)]))
if os.environ.get('DEBUG'):
    for (x, y) in [(0, 22), (2, 22), (15, 11), (31, 3)]:
        c = world.cell_info(x, y)
        print((x, y), terrain[y][x], round(c.height, 2), round(c.temperature, 2), round(c.wetness, 2), c.vegetation, round(c.soil, 2),
              sorted(((round(biome_points(t, c), 1), t) for t in TERRAINS), reverse=True)[:4])
